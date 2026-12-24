use crate::error::{AppError, Result};
use async_trait::async_trait;
use bytes::Bytes;
use encoding_rs::{GB18030, UTF_16BE, UTF_16LE};
use std::collections::HashMap;

mod docx;
mod pdf;
mod pdf_text;
pub mod office;

#[async_trait]
pub trait FileParser: Send + Sync {
    async fn parse(&self, data: Bytes) -> Result<String>;
}

pub struct GenericFileParser {
    dispatcher: HashMap<String, Box<dyn FileParser>>,
}

fn utf8_suspicion(bytes: &[u8]) -> (usize, usize) {
    let (mut valid_bytes, mut invalid) = (0usize, 0usize);
    let mut index = 0usize;
    while index < bytes.len() {
        let byte = bytes[index];
        if byte < 0x80 {
            index += 1;
            continue;
        }
        let width = match byte {
            0xC2..=0xDF => 2,
            0xE0..=0xEF => 3,
            0xF0..=0xF4 => 4,
            _ => 0,
        };
        if width > 0
            && index + width <= bytes.len()
            && std::str::from_utf8(&bytes[index..index + width]).is_ok()
        {
            valid_bytes += width;
            index += width;
        } else {
            invalid += 1;
            index += 1;
        }
    }
    (valid_bytes, invalid)
}

fn decode_utf16(bytes: &[u8], little_endian: bool) -> Option<String> {
    let encoding = if little_endian { UTF_16LE } else { UTF_16BE };
    let (text, had_errors) = encoding.decode_without_bom_handling(bytes);
    (!had_errors).then(|| text.into_owned())
}

/// Decode plain text without silently turning damaged UTF-8 into GB18030 mojibake.
pub fn decode_text(bytes: &[u8]) -> std::result::Result<String, String> {
    if bytes.is_empty() {
        return Ok(String::new());
    }
    if let Some(rest) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8(rest.to_vec())
            .map_err(|_| "文本带 UTF-8 BOM，但正文包含无效字节，请重新导出为 UTF-8".into());
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        return decode_utf16(rest, true)
            .ok_or_else(|| "UTF-16LE 文本包含无效字节，请重新导出为 UTF-8".into());
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        return decode_utf16(rest, false)
            .ok_or_else(|| "UTF-16BE 文本包含无效字节，请重新导出为 UTF-8".into());
    }
    if let Ok(text) = String::from_utf8(bytes.to_vec()) {
        return Ok(text.trim_start_matches('\u{feff}').to_owned());
    }

    // UTF-16 without a BOM usually has many NUL bytes on one side of each code unit.
    if bytes.len() >= 4 && bytes.len() % 2 == 0 {
        let pairs = bytes.len() / 2;
        let even_nuls = bytes.iter().step_by(2).filter(|byte| **byte == 0).count();
        let odd_nuls = bytes.iter().skip(1).step_by(2).filter(|byte| **byte == 0).count();
        if odd_nuls * 4 >= pairs * 3 && even_nuls * 2 < pairs {
            return decode_utf16(bytes, true)
                .ok_or_else(|| "疑似 UTF-16LE 文本包含无效字节，请重新导出为 UTF-8".into());
        }
        if even_nuls * 4 >= pairs * 3 && odd_nuls * 2 < pairs {
            return Ok(decode_utf16(bytes, false)
                .ok_or_else(|| "疑似 UTF-16BE 文本包含无效字节，请重新导出为 UTF-8".to_string())?);
        }
    }

    if bytes.contains(&0) {
        return Err("文本包含 NUL 字节，可能不是纯文本或使用了不支持的编码".into());
    }

    // Real GB18030 text mostly fails UTF-8 scanning, while a file that was
    // originally UTF-8 and lost a few bytes still has a clear valid majority.
    let (valid_bytes, invalid) = utf8_suspicion(bytes);
    if valid_bytes > 0 && invalid <= valid_bytes {
        return Err("文本疑似是损坏的 UTF-8，已阻止按 GB18030 猜测以免产生乱码；请重新导出为 UTF-8".into());
    }

    let (text, _, had_errors) = GB18030.decode(bytes);
    if had_errors {
        return Err("文本编码无法识别，请另存为 UTF-8 或明确的 GB18030".into());
    }
    Ok(text.into_owned())
}

impl GenericFileParser {
    pub async fn parse(&self, data: Bytes, extension: &str) -> Result<String> {
        let extension=extension.to_ascii_lowercase();
        if ["ppt","pptx","pptm","docx","xlsx","xlsm","odt","odp","ods"].contains(&extension.as_str()){
            return office::extract(&data,&extension).map_err(AppError::LLMError);
        }
        if ["txt","md","csv","tsv","json","yaml","yml","py","c","cpp","h","hpp","rs","js","ts","tsx","jsx","java","ipynb","tex","latex","xml","html","htm","log","rst","srt","vtt","sql","m","r","toml","ini"].contains(&extension.as_str()) {
            let text=decode_text(&data).map_err(AppError::LLMError)?;
            return Ok(text);
        }
        let parser = self
            .dispatcher
            .get(&extension)
            .ok_or(AppError::UnsupportedFileExtensionError(extension.into()))?;

        parser.parse(data).await
    }
}

pub fn new_generic_file_reader() -> GenericFileParser {
    let dispatcher = HashMap::from([("pdf".into(), pdf::new()), ("docx".into(), docx::new())]);
    GenericFileParser { dispatcher }
}

#[cfg(test)]
mod tests {
    use super::decode_text;

    #[test]
    fn decodes_utf8_and_strips_bom() {
        let mut bytes = vec![0xEF, 0xBB, 0xBF];
        bytes.extend_from_slice("中文讲义".as_bytes());
        assert_eq!(decode_text(&bytes).unwrap(), "中文讲义");
    }

    #[test]
    fn decodes_utf16_with_bom() {
        let text = "课程资料";
        let mut bytes = vec![0xFF, 0xFE];
        for unit in text.encode_utf16() {
            bytes.extend_from_slice(&unit.to_le_bytes());
        }
        assert_eq!(decode_text(&bytes).unwrap(), text);
    }

    #[test]
    fn rejects_damaged_utf8_instead_of_guessing_gb18030() {
        // “你好” with the final UTF-8 byte replaced by a space.
        let bytes = [0xE4, 0xBD, 0xA0, 0xE5, 0xA5, 0x20, b'\n'];
        let error = decode_text(&bytes).unwrap_err();
        assert!(error.contains("损坏的 UTF-8"));
    }

    #[test]
    fn still_decodes_legacy_gb18030() {
        let (encoded, _, had_errors) = encoding_rs::GBK.encode("电力电子技术");
        assert!(!had_errors);
        assert_eq!(decode_text(&encoded).unwrap(), "电力电子技术");
    }

    #[test]
    fn keeps_decoding_realistic_legacy_gb18030_documents() {
        for sample in [
            "电力电子技术是研究电能变换的学科，包括整流、逆变、斩波和交流调压。",
            "第一章 半导体器件基础：掌握二极管、三极管的伏安特性与开关过程。",
            "实验报告要求：记录输入输出波形，计算效率与纹波系数，分析误差来源。",
            "请同学们注意，本周五之前提交作业，逾期不再受理。",
        ] {
            let (encoded, _, had_errors) = encoding_rs::GBK.encode(sample);
            assert!(!had_errors);
            assert_eq!(decode_text(&encoded).unwrap(), sample);
        }
    }

    #[test]
    fn rejects_unrecoverable_binary_or_bad_utf8() {
        assert!(decode_text(&[0xFF, 0xFF, 0xFF]).is_err());
        assert!(decode_text(&[0xC4, 0xE3, 0x00, 0x41]).is_err());
    }
}
