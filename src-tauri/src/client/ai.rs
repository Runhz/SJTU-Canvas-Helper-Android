use super::Client;
use crate::{
    error::Result,
    model::{CanvasVideoSubTitle, File, LLMChatMessage},
    utils::time::format_time,
};
use std::path::Path;

impl Client {
    pub async fn chat<S: Into<String>>(&self, prompt: S) -> Result<String> {
        self.llm_cli.chat(prompt.into()).await
    }

    async fn read_file_content(&self, file: &File) -> Result<String> {
        let path = Path::new(&file.display_name);
        let ext = path
            .extension()
            .and_then(|os_str| os_str.to_str())
            .unwrap_or("");
        let mut resp = self.get_request(&file.url, None::<&str>).await?.error_for_status()?;
        const LIMIT: usize = 25 * 1024 * 1024;
        if resp.content_length().is_some_and(|size|size>LIMIT as u64) { return Err(crate::error::AppError::LLMError("文件超过25MB，请选择较小资料".into())); }
        let mut buffer=Vec::new();
        while let Some(chunk)=resp.chunk().await? { if buffer.len()+chunk.len()>LIMIT {return Err(crate::error::AppError::LLMError("文件超过25MB，请选择较小资料".into()));}buffer.extend_from_slice(&chunk); }
        let data = bytes::Bytes::from(buffer);
        let text = self.file_parser.parse(data, ext).await?;
        if text.trim().is_empty(){ return Err(crate::error::AppError::LLMError("资料没有可提取文字，扫描件请先取得文字版本".into())); }
        if text.chars().count()>100_000{return Err(crate::error::AppError::LLMError("资料文字过长，请拆分后提问".into()));}
        Ok(text)
    }

    fn default_file_summary_request(file_name: &str) -> String {
        format!(
            "请先总结这份文件。若它与作业相关，请额外列出得分点、提交要求、截止时间、文件格式限制和任何容易遗漏的注意事项。请使用 Markdown 输出，不要把整段内容包在代码块里。文件名：{file_name}"
        )
    }

    fn build_file_chat_prompt(&self, file: &File, text: &str, messages: &[LLMChatMessage]) -> String {
        let history = messages
            .iter()
            .map(|message| {
                let speaker = if message.role.eq_ignore_ascii_case("assistant") {
                    "AI"
                } else {
                    "User"
                };
                format!("{speaker}: {}", message.content.trim())
            })
            .collect::<Vec<_>>()
            .join("\n\n");

        format!(
            "你是一个大学课程助教，正在围绕同一份课程文件与学生持续对话。请优先依据文件内容回答；如果问题超出文件内容，请明确说明这一点，再给出最接近的帮助。回答请使用 Markdown，但不要把整段回答包在代码块中。\n\n文件名：{}\n\n文件内容：\n{}\n\n对话历史：\n{}",
            file.display_name, text, history
        )
    }

    pub async fn chat_with_file(&self, file: &File, messages: &[LLMChatMessage]) -> Result<String> {
        let text = self.read_file_content(file).await?;
        let prompt = self.build_file_chat_prompt(file, &text, messages);
        tracing::info!("File Chat Prompt built for: {}", file.display_name);
        self.llm_cli.chat(prompt).await
    }

    pub async fn chat_with_file_stream(
        &self,
        file: &File,
        messages: &[LLMChatMessage],
        on_chunk: &mut (dyn FnMut(String) + Send),
    ) -> Result<String> {
        let text = self.read_file_content(file).await?;
        let prompt = self.build_file_chat_prompt(file, &text, messages);
        tracing::info!("File Stream Chat Prompt built for: {}", file.display_name);
        self.llm_cli.chat_stream(prompt, on_chunk).await
    }

    pub async fn explain_file(&self, file: &File) -> Result<String> {
        let messages = vec![LLMChatMessage {
            role: "user".to_string(),
            content: Self::default_file_summary_request(&file.display_name),
        }];
        self.chat_with_file(file, &messages).await
    }

    pub fn compress_subtitle(&self, subtitle: &[CanvasVideoSubTitle]) -> Result<String> {
        fn append_cue(text: &mut String, cue: &str) {
            let cue = cue.trim();
            if cue.is_empty() {
                return;
            }
            if let (Some(previous), Some(next)) = (text.chars().last(), cue.chars().next()) {
                let needs_space = (previous.is_ascii_alphanumeric() && next.is_ascii_alphanumeric())
                    || (matches!(previous, ',' | ';' | ':' | ')' | ']') && next.is_ascii_alphanumeric());
                if needs_space && !previous.is_whitespace() {
                    text.push(' ');
                }
            }
            text.push_str(cue);
        }

        fn is_closing(ch: char) -> bool {
            matches!(ch, '"' | '\'' | '”' | '’' | ')' | '）' | ']' | '】' | '}' | '》')
        }

        fn is_sentence_end(chars: &[(usize, char)], index: usize) -> bool {
            match chars[index].1 {
                '。' | '！' | '？' | '!' | '?' | '…' => true,
                '.' => {
                    let previous = index.checked_sub(1).map(|i| chars[i].1);
                    let next = chars.get(index + 1).map(|(_, ch)| *ch);
                    if next == Some('.') {
                        return false;
                    }
                    !(previous.is_some_and(|ch| ch.is_ascii_digit())
                        && next.is_some_and(|ch| ch.is_ascii_digit()))
                }
                _ => false,
            }
        }

        let mut combined = String::new();
        let mut spans: Vec<(usize, usize, u64)> = Vec::new();
        for item in subtitle {
            let start = combined.len();
            append_cue(&mut combined, &item.res);
            if combined.len() > start {
                spans.push((start, combined.len(), item.bg));
            }
        }
        if combined.is_empty() {
            return Ok(String::new());
        }

        let chars: Vec<(usize, char)> = combined.char_indices().collect();
        let mut result = String::new();
        let mut sentence_start = 0usize;
        let mut index = 0usize;
        let mut emit_sentence = |start: usize, end: usize| {
            let sentence = combined[start..end].trim();
            if sentence.is_empty() {
                return;
            }
            let time = spans
                .iter()
                .find(|(span_start, span_end, _)| *span_end > start && *span_start < end)
                .map(|(_, _, bg)| *bg)
                .unwrap_or_else(|| spans.last().map(|(_, _, bg)| *bg).unwrap_or(0));
            result.push_str(&format!("[{}] {} ", format_time(time), sentence));
        };

        while index < chars.len() {
            if !is_sentence_end(&chars, index) {
                index += 1;
                continue;
            }
            let mut end_index = index + 1;
            while end_index < chars.len()
                && (is_sentence_end(&chars, end_index) || matches!(chars[end_index].1, '.' | '…'))
            {
                end_index += 1;
            }
            while end_index < chars.len() && is_closing(chars[end_index].1) {
                end_index += 1;
            }
            let end = if end_index < chars.len() { chars[end_index].0 } else { combined.len() };
            emit_sentence(sentence_start, end);
            sentence_start = end;
            index = end_index;
        }
        if sentence_start < combined.len() {
            emit_sentence(sentence_start, combined.len());
        }
        Ok(result.trim().to_string())
    }

    fn default_subtitle_summary_request() -> String {
        "请先总结这节课的核心内容。重点关注课程活动与通知、作业/小测/考试/签到提醒，以及主要知识点与框架；如果合适，请引用对应的字幕时间点。请使用 Markdown 输出。".to_string()
    }

    fn build_subtitle_chat_prompt(
        &self,
        compressed_subtitle: &str,
        messages: &[LLMChatMessage],
    ) -> String {
        let history = messages
            .iter()
            .map(|message| {
                let speaker = if message.role.eq_ignore_ascii_case("assistant") {
                    "AI"
                } else {
                    "User"
                };
                format!("{speaker}: {}", message.content.trim())
            })
            .collect::<Vec<_>>()
            .join("\n\n");

        format!(
            "你是一个大学课程助教，正在围绕一段课程视频字幕与学生持续对话。请优先依据字幕回答；如果问题超出字幕，请明确说明。回答请使用 Markdown。字幕中包含一些时间点，格式为 `[HH:MM:SS,FFF]`；当你引用时间点时，请保留这个格式，方便前端跳转。\n\n视频字幕：\n{}\n\n对话历史：\n{}",
            compressed_subtitle, history
        )
    }

    pub async fn chat_with_subtitle(
        &self,
        canvas_course_id: i64,
        messages: &[LLMChatMessage],
    ) -> Result<String> {
        let subtitle = crate::client::video::select_subtitles(
            self.get_subtitle(canvas_course_id).await?,
            true,
        );
        let compressed_subtitle = self.compress_subtitle(&subtitle)?;
        let prompt = self.build_subtitle_chat_prompt(&compressed_subtitle, messages);
        tracing::info!("Subtitle Chat Prompt built for course id: {}", canvas_course_id);
        self.llm_cli.chat(prompt).await
    }

    pub async fn chat_with_subtitle_stream(
        &self,
        canvas_course_id: i64,
        messages: &[LLMChatMessage],
        on_chunk: &mut (dyn FnMut(String) + Send),
    ) -> Result<String> {
        let subtitle = crate::client::video::select_subtitles(
            self.get_subtitle(canvas_course_id).await?,
            true,
        );
        let compressed_subtitle = self.compress_subtitle(&subtitle)?;
        let prompt = self.build_subtitle_chat_prompt(&compressed_subtitle, messages);
        tracing::info!(
            "Subtitle Stream Chat Prompt built for course id: {}",
            canvas_course_id
        );
        self.llm_cli.chat_stream(prompt, on_chunk).await
    }

    pub async fn summarize_subtitle(&self, canvas_course_id: i64) -> Result<String> {
        let messages = vec![LLMChatMessage {
            role: "user".to_string(),
            content: Self::default_subtitle_summary_request(),
        }];
        self.chat_with_subtitle(canvas_course_id, &messages).await
    }
}

#[cfg(test)]
mod tests {
    use super::Client;
    use crate::model::CanvasVideoSubTitle;

    fn cue(bg: u64, text: &str) -> CanvasVideoSubTitle {
        CanvasVideoSubTitle {
            bg,
            ed: bg + 900,
            res: text.into(),
            ..Default::default()
        }
    }

    #[test]
    fn subtitle_joining_preserves_english_spaces_and_sentence_boundaries() {
        let client = Client::new("https://example.test", "key", "https://llm.test", "model", None);
        let lines = vec![
            cue(0, "Hello"),
            cue(1_000, "world."),
            cue(2_000, "How"),
            cue(3_000, "are you?"),
            cue(4_000, "We use 3."),
            cue(5_000, "14159 here."),
        ];
        let text = client.compress_subtitle(&lines).unwrap();
        assert!(text.contains("[00:00:00,000] Hello world."));
        assert!(text.contains("[00:00:02,000] How are you?"));
        assert!(text.contains("We use 3.14159 here."));
        assert!(!text.contains("Helloworld"));
    }

    #[test]
    fn subtitle_sentences_keep_chinese_closing_quotes_and_question_marks() {
        let client = Client::new("https://example.test", "key", "https://llm.test", "model", None);
        let lines = vec![
            cue(1_000, "老师说"),
            cue(2_000, "“……。"),
            cue(3_000, "下一句？"),
        ];
        let text = client.compress_subtitle(&lines).unwrap();
        assert!(text.contains("[00:00:01,000] 老师说“……。"));
        assert!(text.contains("[00:00:03,000] 下一句？"));
    }
}
