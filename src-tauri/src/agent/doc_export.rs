//! Lightweight native DOCX & XLSX binary builders for local export using existing workspace crates.

use std::io::Cursor;

use base64::Engine;
use docx_rs::{Docx, Paragraph, Run, Table, TableCell, TableRow};
use rust_xlsxwriter::{Format, Workbook};
use serde_json::Value;

const MAX_XLSX_ROWS:usize=1_048_576;
const MAX_XLSX_COLUMNS:usize=16_384;

/// Split one Markdown pipe-table row without breaking escaped pipes, code spans or math.
pub(crate) fn split_markdown_row(line:&str)->Vec<String>{
    let trimmed=line.trim();
    let chars:Vec<char>=trimmed.chars().collect();
    let mut start=0usize;
    let mut end=chars.len();
    if start<end&&chars[start]=='|'{start+=1}
    if end>start&&chars[end-1]=='|'&&(end<2||chars[end-2]!='\\'){end-=1}
    let mut cells=Vec::new();
    let mut current=String::new();
    let(mut escaped,mut in_code,mut in_math)=(false,false,false);
    let mut index=start;
    while index<end{
        let ch=chars[index];
        if escaped{
            if ch=='|'{current.push('|')}else{current.push('\\');current.push(ch)}
            escaped=false;index+=1;continue;
        }
        if ch=='\\'{escaped=true;index+=1;continue;}
        if ch=='`'&&!in_math{in_code=!in_code;current.push(ch);index+=1;continue;}
        if ch=='$'&&!in_code{
            current.push(ch);
            if index+1<end&&chars[index+1]=='$'{current.push('$');index+=1;}
            in_math=!in_math;index+=1;continue;
        }
        if ch=='|'&&!in_code&&!in_math{cells.push(current.trim().to_string());current.clear();}
        else{current.push(ch)}
        index+=1;
    }
    cells.push(current.trim().to_string());
    cells
}

fn is_table_separator(cells:&[String])->bool{
    !cells.is_empty()&&cells.iter().all(|cell|{let value=cell.trim();!value.is_empty()&&value.contains('-')&&value.chars().all(|ch|matches!(ch,'-'|':'|' '))})
}

fn validate_xlsx_shape(headers:&[String],rows:&[Vec<Value>])->std::result::Result<(),String>{
    let max_columns=headers.len().max(rows.iter().map(Vec::len).max().unwrap_or(0));
    if max_columns>MAX_XLSX_COLUMNS{return Err(format!("XLSX 共 {max_columns} 列，超过 Excel 的 {MAX_XLSX_COLUMNS} 列上限，未生成文件"))}
    let total_rows=rows.len()+usize::from(!headers.is_empty());
    if total_rows>MAX_XLSX_ROWS{return Err(format!("XLSX 共 {total_rows} 行，超过 Excel 的 {MAX_XLSX_ROWS} 行上限，未生成文件"))}
    Ok(())
}

pub fn build_docx_base64(title: &str, markdown_or_text: &str) -> std::result::Result<String, String> {
    let clean_title = title.trim();
    if markdown_or_text.trim().is_empty() {
        return Err("导出 DOCX 的正文内容不能为空".into());
    }

    let mut docx = Docx::new();
    if !clean_title.is_empty() {
        docx = docx.add_paragraph(
            Paragraph::new().add_run(Run::new().add_text(clean_title).size(36).bold()),
        );
    }

    let lines: Vec<&str> = markdown_or_text.lines().collect();
    let mut i = 0;
    while i < lines.len() {
        let trimmed = lines[i].trim();
        if trimmed.is_empty() {
            i += 1;
            continue;
        }
        // Simple markdown pipe table detection
        if trimmed.starts_with('|') && trimmed.contains('|') {
            let mut rows: Vec<TableRow> = Vec::new();
            while i < lines.len() {
                let row_line = lines[i].trim();
                if !row_line.starts_with('|') {
                    break;
                }
                let is_sep = is_table_separator(&split_markdown_row(row_line));
                if !is_sep {
                    let is_header = rows.is_empty();
                    let cells: Vec<TableCell> = split_markdown_row(row_line)
                        .into_iter()
                        .map(|cell| {
                            let mut run = Run::new().add_text(cell).size(21);
                            if is_header {
                                run = run.bold();
                            }
                            TableCell::new().add_paragraph(Paragraph::new().add_run(run))
                        })
                        .collect();
                    if !cells.is_empty() {
                        rows.push(TableRow::new(cells));
                    }
                }
                i += 1;
            }
            if !rows.is_empty() {
                docx = docx.add_table(Table::new(rows));
            }
            continue;
        }

        let p = if let Some(h1) = trimmed.strip_prefix("# ") {
            Paragraph::new().add_run(Run::new().add_text(h1.trim()).size(30).bold())
        } else if let Some(h2) = trimmed.strip_prefix("## ") {
            Paragraph::new().add_run(Run::new().add_text(h2.trim()).size(26).bold())
        } else if let Some(h3) = trimmed.strip_prefix("### ") {
            Paragraph::new().add_run(Run::new().add_text(h3.trim()).size(23).bold())
        } else if let Some(bullet) = trimmed
            .strip_prefix("- ")
            .or_else(|| trimmed.strip_prefix("* "))
        {
            Paragraph::new().add_run(Run::new().add_text(format!("• {}", bullet.trim())).size(22))
        } else {
            Paragraph::new().add_run(Run::new().add_text(trimmed.replace("**", "")).size(22))
        };
        docx = docx.add_paragraph(p);
        i += 1;
    }

    let mut bytes = Vec::new();
    docx.build()
        .pack(Cursor::new(&mut bytes))
        .map_err(|e| format!("DOCX 打包失败：{e}"))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

pub fn build_xlsx_base64(
    sheet_name: &str,
    headers: &[String],
    rows: &[Vec<Value>],
) -> std::result::Result<String, String> {
    if headers.is_empty() && rows.is_empty() {
        return Err("导出 XLSX 需要至少一行表头或数据".into());
    }
    validate_xlsx_shape(headers,rows)?;
    let mut workbook = Workbook::new();
    let worksheet = workbook.add_worksheet();
    let clean_sheet: String = sheet_name
        .chars()
        .filter(|c| !matches!(c, ':' | '\\' | '/' | '?' | '*' | '[' | ']'))
        .take(31)
        .collect();
    let clean_sheet=clean_sheet.trim().trim_matches('\'');
    worksheet.set_name(if clean_sheet.is_empty(){"数据表"}else{clean_sheet}).map_err(|e|format!("XLSX 工作表名称无效：{e}"))?;

    let header_fmt = Format::new().set_bold();
    let mut start_row: u32 = 0;

    if !headers.is_empty() {
        for (col_idx, h) in headers.iter().enumerate() {
            let col = col_idx as u16;
            worksheet
                .write_string_with_format(0, col, h, &header_fmt)
                .map_err(|e| format!("XLSX 写入表头失败：{e}"))?;
            let width = (h.chars().count().clamp(8, 36) as f64) + 3.0;
            let _ = worksheet.set_column_width(col, width);
        }
        start_row = 1;
    }

    for (r_idx, row) in rows.iter().enumerate() {
        let excel_row = start_row + (r_idx as u32);
        for (c_idx, cell) in row.iter().enumerate() {
            let col = c_idx as u16;
            match cell {
                Value::Number(n) => {
                    if let Some(f) = n.as_f64() {
                        worksheet
                            .write_number(excel_row, col, f)
                            .map_err(|e| format!("XLSX 写入数值失败：{e}"))?;
                    }
                }
                Value::Bool(b) => {
                    worksheet
                        .write_string(excel_row, col, if *b { "TRUE" } else { "FALSE" })
                        .map_err(|e| format!("XLSX 写入布尔失败：{e}"))?;
                }
                Value::Null => {}
                Value::String(s) => {
                    worksheet
                        .write_string(excel_row, col, s)
                        .map_err(|e| format!("XLSX 写入文本失败：{e}"))?;
                }
                other => {
                    worksheet
                        .write_string(excel_row, col, other.to_string())
                        .map_err(|e| format!("XLSX 写入单元格失败：{e}"))?;
                }
            }
        }
    }

    let bytes = workbook
        .save_to_buffer()
        .map_err(|e| format!("XLSX 打包失败：{e}"))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine;
    use std::io::{Cursor, Read};

    fn archive_text(encoded:&str,name:&str)->String{
        let raw=base64::engine::general_purpose::STANDARD.decode(encoded).unwrap();
        let mut zip=zip::ZipArchive::new(Cursor::new(raw)).unwrap();
        let mut xml=String::new();
        zip.by_name(name).unwrap().read_to_string(&mut xml).unwrap();
        xml
    }

    #[test]
    fn builds_valid_docx_and_xlsx_archives() {
        let docx_b64 = build_docx_base64("复习提纲", "# 重点\n- Buck 变换器\n| 项目 | 值 |\n| --- | --- |\n| Vo | 12V |").unwrap();
        let docx_raw = base64::engine::general_purpose::STANDARD.decode(docx_b64).unwrap();
        assert!(docx_raw.starts_with(b"PK\x03\x04"));

        let xlsx_b64 = build_xlsx_base64(
            "实验数据",
            &["序号".into(), "电压(V)".into()],
            &[vec![Value::from(1), Value::from(12.5)]],
        )
        .unwrap();
        let xlsx_raw = base64::engine::general_purpose::STANDARD.decode(xlsx_b64).unwrap();
        assert!(xlsx_raw.starts_with(b"PK\x03\x04"));
    }

    #[test]
    fn markdown_rows_preserve_escaped_pipes_code_and_math(){
        assert_eq!(split_markdown_row("| a \\| b | `x|y` | $|z|$ | c |"),vec!["a | b","`x|y`","$|z|$","c"]);
        assert_eq!(split_markdown_row("| a | |"),vec!["a",""]);
        assert!(is_table_separator(&split_markdown_row("| :--- | ---: |")));
    }

    #[test]
    fn docx_exports_all_table_columns_instead_of_truncating_at_twelve(){
        let header=(0..13).map(|i|format!("列{i}")).collect::<Vec<_>>().join(" | ");
        let values=(0..13).map(|i|format!("值{i}")).collect::<Vec<_>>().join(" | ");
        let markdown=format!("| {header} |\n| --- |\n| {values} |");
        let xml=archive_text(&build_docx_base64("表格", &markdown).unwrap(),"word/document.xml");
        assert!(xml.contains("列12"));
        assert!(xml.contains("值12"));
        assert_eq!(xml.matches("<w:tc>").count(),26);
    }

    #[test]
    fn xlsx_exports_beyond_old_row_and_column_caps_and_rejects_excel_limits(){
        let headers=(0..51).map(|i|format!("H{i}")).collect::<Vec<_>>();
        let rows=(0..2001).map(|i|vec![Value::from(i as u64+1)]).collect::<Vec<_>>();
        let xml=archive_text(&build_xlsx_base64("完整数据",&headers,&rows).unwrap(),"xl/worksheets/sheet1.xml");
        assert!(xml.contains("r=\"AY1\""));
        assert!(xml.contains("r=\"A2002\""));
        assert!(xml.contains("2001"));
        let too_many_columns=vec!["x".to_string();MAX_XLSX_COLUMNS+1];
        assert!(validate_xlsx_shape(&too_many_columns,&[]).unwrap_err().contains("列上限"));
        assert!(validate_xlsx_shape(&[],&vec![vec![];MAX_XLSX_ROWS+1]).unwrap_err().contains("行上限"));
    }
}
