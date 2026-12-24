//! Text-only Office reading. No Office installation, external process or PDF conversion.
use std::{collections::{HashMap,HashSet},io::{Cursor,Read}};
use quick_xml::{Reader,events::Event};
const XML_LIMIT:u64=32*1024*1024;
const TEXT_LIMIT:usize=16*1024*1024;
type Result<T>=std::result::Result<T,String>;

#[derive(Clone,Debug)]
struct Sheet {
    name:String,
    path:String,
}

#[derive(Clone,Default)]
struct WorkbookInfo {
    sheets:Vec<Sheet>,
    date_1904:bool,
}

#[derive(Clone,Default)]
struct CellStyles {
    formats:Vec<String>,
}

#[derive(Default)]
struct CellState {
    kind:String,
    style:usize,
    coordinate:String,
    cached:String,
    inline:String,
    formula:String,
    in_cell:bool,
    in_formula:bool,
    in_value:bool,
    in_text:bool,
}

fn read_zip(zip:&mut zip::ZipArchive<Cursor<&[u8]>>,name:&str)->Result<String>{
    let mut f=zip.by_name(name).map_err(|_|format!("课件缺少必要内容：{name}"))?;
    if f.size()>XML_LIMIT{return Err("单个课件内容块过大，请拆分课件后读取".into())}
    let mut s=String::new();f.by_ref().take(XML_LIMIT+1).read_to_string(&mut s).map_err(|_|"课件 XML 无法读取")?;
    if s.len()>XML_LIMIT as usize{return Err("课件解压内容过大".into())}Ok(s)
}
fn local(name:&[u8])->&[u8]{name.rsplit(|v|*v==b':').next().unwrap_or(name)}
pub fn xml_text(xml:&str)->Result<String>{
    let mut reader=Reader::from_str(xml);let mut result=String::new();
    loop{match reader.read_event().map_err(|_|"课件 XML 结构损坏")?{
        Event::Text(t)=>result.push_str(&t.unescape().map_err(|_|"课件文字转义损坏")?),
        Event::CData(t)=>result.push_str(&String::from_utf8_lossy(&t)),
        Event::End(e) if [b"p".as_slice(),b"row",b"tr",b"si"].contains(&local(e.name().as_ref()))=>result.push('\n'),
        Event::End(e) if local(e.name().as_ref())==b"tc"=>result.push('\t'),
        Event::Empty(e) if [b"br".as_slice(),b"tab"].contains(&local(e.name().as_ref()))=>result.push(' '),
        Event::Eof=>break,_=>{}
    }if result.len()>TEXT_LIMIT{return Err("课件解出的文字过多，请按章节拆分".into())}}
    Ok(result.trim().to_string())
}
fn relations(xml:&str)->Result<HashMap<String,(String,String)>>{
    let mut r=Reader::from_str(xml);let mut values=HashMap::new();
    loop{match r.read_event().map_err(|_|"课件关系表损坏")?{Event::Empty(e)|Event::Start(e) if local(e.name().as_ref())==b"Relationship"=>{
        let(mut id,mut target,mut kind,mut external)=(String::new(),String::new(),String::new(),false);
        for a in e.attributes(){let a=a.map_err(|_|"课件关系表损坏")?;let value=a.decode_and_unescape_value(r.decoder()).map_err(|_|"课件关系表编码损坏")?.into_owned();match a.key.as_ref(){b"Id"=>id=value,b"Target"=>target=value,b"Type"=>kind=value,b"TargetMode"=>external=value=="External",_=>{}}};
        if !external{values.insert(id,(target,kind));}
    },Event::Eof=>break,_=>{}}}Ok(values)
}
fn archive_path(base:&str,target:&str)->Result<String>{
    let mut parts:Vec<&str>=if target.starts_with('/') {vec![]}else{base.rsplit_once('/').map(|(p,_)|p.split('/').collect()).unwrap_or_default()};
    for part in target.trim_start_matches('/').split('/') {match part{".."=>{if parts.pop().is_none(){return Err("课件关系路径无效".into())}},"."|""=>{},p=>parts.push(p)}}Ok(parts.join("/"))
}

fn workbook_info(zip:&mut zip::ZipArchive<Cursor<&[u8]>>)->Result<WorkbookInfo>{
    let workbook=read_zip(zip,"xl/workbook.xml")?;
    let rels=relations(&read_zip(zip,"xl/_rels/workbook.xml.rels")?)?;
    let mut reader=Reader::from_str(&workbook);
    let (mut sheets,mut date_1904)=(Vec::new(),false);
    loop{match reader.read_event().map_err(|_|"工作簿目录损坏")?{
        Event::Empty(e)|Event::Start(e) if local(e.name().as_ref())==b"workbookPr"=>{
            for a in e.attributes(){let a=a.map_err(|_|"工作簿属性损坏")?;if local(a.key.as_ref())==b"date1904"{
                let value=a.decode_and_unescape_value(reader.decoder()).map_err(|_|"工作簿属性编码损坏")?;
                date_1904=matches!(value.as_ref(),"1"|"true"|"TRUE");
            }}
        },
        Event::Empty(e)|Event::Start(e) if local(e.name().as_ref())==b"sheet"=>{
            let(mut name,mut id)=(String::new(),String::new());
            for a in e.attributes(){let a=a.map_err(|_|"工作表目录损坏")?;let value=a.decode_and_unescape_value(reader.decoder()).map_err(|_|"工作表目录编码损坏")?.into_owned();match a.key.as_ref(){b"name"=>name=value,b"r:id"=>id=value,_=>{}}}
            if !name.is_empty()&&!id.is_empty(){
                let target=rels.get(&id).map(|v|v.0.as_str()).ok_or("工作表关联缺失")?;
                sheets.push(Sheet{name,path:archive_path("xl/workbook.xml",target)?});
            }
        },
        Event::Eof=>break,_=>{}
    }}
    Ok(WorkbookInfo{sheets,date_1904})
}

fn builtin_format(id:u32)->Option<&'static str>{
    match id{
        9=>Some("0%"),10=>Some("0.00%"),14=>Some("yyyy-mm-dd"),15=>Some("d-mmm-yy"),
        16=>Some("d-mmm"),17=>Some("mmm-yy"),18=>Some("h:mm AM/PM"),19=>Some("h:mm:ss AM/PM"),
        20=>Some("h:mm"),21=>Some("h:mm:ss"),22=>Some("m/d/yy h:mm"),45=>Some("mm:ss"),
        46=>Some("[h]:mm:ss"),47=>Some("mmss.0"),_=>None
    }
}

fn cell_styles(zip:&mut zip::ZipArchive<Cursor<&[u8]>>)->Result<CellStyles>{
    let Ok(xml)=read_zip(zip,"xl/styles.xml") else{return Ok(CellStyles::default())};
    let mut reader=Reader::from_str(&xml);
    let mut custom=HashMap::<u32,String>::new();
    let mut formats=Vec::new();
    let mut in_cell_xfs=false;
    loop{match reader.read_event().map_err(|_|"表格样式损坏")?{
        Event::Empty(e)|Event::Start(e) if local(e.name().as_ref())==b"numFmt"=>{
            let(mut id,mut code)=(0u32,String::new());
            for a in e.attributes(){let a=a.map_err(|_|"表格样式损坏")?;let value=a.decode_and_unescape_value(reader.decoder()).map_err(|_|"表格样式编码损坏")?.into_owned();match a.key.as_ref(){b"numFmtId"=>{if let Ok(n)=value.parse(){id=n}},b"formatCode"=>code=value,_=>{}}}
            if id>0&&!code.is_empty(){custom.insert(id,code);}
        },
        Event::Start(e) if local(e.name().as_ref())==b"cellXfs"=>in_cell_xfs=true,
        Event::End(e) if local(e.name().as_ref())==b"cellXfs"=>in_cell_xfs=false,
        Event::Empty(e)|Event::Start(e) if in_cell_xfs&&local(e.name().as_ref())==b"xf"=>{
            let mut id=0u32;
            for a in e.attributes(){let a=a.map_err(|_|"表格样式损坏")?;if a.key.as_ref()==b"numFmtId"{
                if let Ok(value)=a.decode_and_unescape_value(reader.decoder()){id=value.parse().unwrap_or(0)}
            }}
            formats.push(custom.get(&id).cloned().or_else(||builtin_format(id).map(str::to_owned)).unwrap_or_default());
        },
        Event::Eof=>break,_=>{}
    }}
    Ok(CellStyles{formats})
}

fn normalized_format_code(code:&str)->String{
    let mut result=String::new();
    let chars:Vec<char>=code.chars().collect();
    let mut index=0usize;
    while index<chars.len(){
        match chars[index]{
            '"'=>{index+=1;while index<chars.len()&&chars[index]!='"'{index+=1}index+=1},
            '\\'=>index+=2,
            '['=>{let start=index+1;let mut end=start;while end<chars.len()&&chars[end]!=']'{end+=1}if end<chars.len(){let inside: String=chars[start..end].iter().collect();let lower=inside.to_lowercase();if lower=="h"||lower=="m"||lower=="s"{result.push_str(&lower)}}index=end+1},
            ch=>{result.push(ch);index+=1}
        }
    }
    result
}

fn civil_from_unix_days(days:i64)->Option<(i64,u32,u32)>{
    let z=days+719_468;
    let era=if z>=0{z}else{z-146_096}/146_097;
    let doe=(z-era*146_097) as u64;
    let yoe=(doe-doe/1_460+doe/36_524-doe/146_096)/365;
    let y=yoe as i64+era*400;
    let doy=doe-(365*yoe+yoe/4-yoe/100);
    let mp=(5*doy+2)/153;
    let day=(doy-(153*mp+2)/5+1) as u32;
    let month=if mp<10{mp+3}else{mp-9} as u32;
    let year=if month<=2{y+1}else{y};
    (1..=9999).contains(&year).then_some((year,month,day))
}

fn excel_datetime(serial:f64,code:&str,date_1904:bool)->Option<String>{
    if !serial.is_finite()||serial<0.0||serial>2_958_465.0{return None}
    let normalized=normalized_format_code(code).to_lowercase();
    let has_date=normalized.contains('y')||normalized.contains('d')||(normalized.contains('m')&&!normalized.contains('h')&&!normalized.contains('s'));
    let has_time=normalized.contains('h')||normalized.contains('s')||normalized.contains("am/pm");
    if !has_date&&!has_time{return None}
    let mut days=serial.floor() as i64;
    let mut seconds=((serial-days as f64)*86_400.0).round() as i64;
    if seconds>=86_400{days+=1;seconds-=86_400}
    let base_unix=if date_1904{-24_107}else if days>=60{-25_569}else{-25_568};
    let(year,month,day)=civil_from_unix_days(base_unix+days)?;
    let hour=seconds/3600;let minute=(seconds%3600)/60;let second=seconds%60;
    Some(match (has_date,has_time){
        (true,true)=>format!("{year:04}-{month:02}-{day:02} {hour:02}:{minute:02}:{second:02}"),
        (true,false)=>format!("{year:04}-{month:02}-{day:02}"),
        _=>format!("{:02}:{:02}:{:02}",hour,minute,second),
    })
}

fn format_numeric(raw:&str,code:&str,date_1904:bool)->String{
    let Ok(number)=raw.parse::<f64>() else{return raw.to_owned()};
    if !number.is_finite(){return raw.to_owned()}
    let normalized=normalized_format_code(code);
    if normalized.contains('%'){
        let before_percent=normalized.split('%').next().unwrap_or("");
        let decimals=before_percent.rsplit_once('.').map(|(_,part)|part.chars().filter(|ch|*ch=='0'||*ch=='#').count()).unwrap_or(0);
        return format!("{:.*}%",decimals,number*100.0);
    }
    excel_datetime(number,&normalized,date_1904).unwrap_or_else(||raw.to_owned())
}

fn shared_strings(zip:&mut zip::ZipArchive<Cursor<&[u8]>>)->Vec<String>{
    let Ok(xml)=read_zip(zip,"xl/sharedStrings.xml") else{return Vec::new()};
    let mut r=Reader::from_str(&xml);let mut shared=Vec::new();let mut text=String::new();
    let(mut inside,mut phonetic)=(false,false);
    loop{match r.read_event(){
        Ok(Event::Start(e)) if local(e.name().as_ref())==b"si"=>{inside=true;phonetic=false;text.clear();},
        Ok(Event::Start(e)) if inside&&local(e.name().as_ref())==b"rPh"=>phonetic=true,
        Ok(Event::End(e)) if local(e.name().as_ref())==b"rPh"=>phonetic=false,
        Ok(Event::Text(e)) if inside&&!phonetic=>{if let Ok(decoded)=e.unescape(){text.push_str(&decoded)}},
        Ok(Event::End(e)) if local(e.name().as_ref())==b"si"=>{shared.push(text.clone());inside=false;},
        Ok(Event::Eof)|Err(_)=>break,_=>{}
    }}shared
}

fn cell_text(cell:&CellState,shared:&[String],styles:&CellStyles,date_1904:bool)->String{
    let cached=match cell.kind.as_str(){
        "s"=>cell.cached.trim().parse::<usize>().ok().and_then(|index|shared.get(index)).cloned().unwrap_or_default(),
        "inlineStr"=>cell.inline.clone(),
        "b"=>if cell.cached.trim()=="1"{"TRUE".into()}else{"FALSE".into()},
        "str"|"e"=>cell.cached.clone(),
        _=>{let code=styles.formats.get(cell.style).map(String::as_str).unwrap_or("");format_numeric(cell.cached.trim(),code,date_1904)}
    };
    let formula=cell.formula.trim().trim_start_matches('=');
    match (formula.is_empty(),cached.trim().is_empty()){
        (true,true)=>String::new(),
        (true,false)=>cached,
        (false,true)=>format!("[公式={formula}，无缓存值]"),
        (false,false)=>format!("{cached} [公式={formula}]"),
    }
}

fn presentation(zip:&mut zip::ZipArchive<Cursor<&[u8]>>)->Result<String>{
    let main=read_zip(zip,"ppt/presentation.xml")?;
    let rels=relations(&read_zip(zip,"ppt/_rels/presentation.xml.rels")?)?;
    let mut reader=Reader::from_str(&main);let mut order=Vec::new();
    loop{match reader.read_event().map_err(|_|"课件目录损坏")?{Event::Empty(e)|Event::Start(e) if local(e.name().as_ref())==b"sldId"=>{
        for a in e.attributes(){let a=a.map_err(|_|"课件页码损坏")?;if a.key.as_ref()==b"r:id"{order.push(a.decode_and_unescape_value(reader.decoder()).map_err(|_|"课件页码损坏")?.into_owned())}}
    },Event::Eof=>break,_=>{}}}
    let mut result=String::new();
    for (i,id) in order.iter().enumerate(){
        let target=&rels.get(id).ok_or("课件页面关联缺失")?.0;let path=archive_path("ppt/presentation.xml",target)?;
        result.push_str(&format!("\n\n[幻灯片 {}]\n{}",i+1,xml_text(&read_zip(zip,&path)?)?));
        let (dir,name)=path.rsplit_once('/').ok_or("课件页面路径无效")?;let rel_path=format!("{dir}/_rels/{name}.rels");
        if let Ok(xml)=read_zip(zip,&rel_path){for(_,(target,kind))in relations(&xml)?{if kind.ends_with("/notesSlide"){let notes=archive_path(&path,&target)?;let text=xml_text(&read_zip(zip,&notes)?)?;if !text.trim().is_empty(){result.push_str(&format!("\n[本页备注]\n{text}"));}}}}
        if result.len()>TEXT_LIMIT{return Err("课件文字过多，请拆分课件后读取".into())}
    }
    if order.is_empty(){return Err("课件没有可读取的幻灯片".into())}Ok(result)
}

fn spreadsheets(zip:&mut zip::ZipArchive<Cursor<&[u8]>>)->Result<String>{
    let shared=shared_strings(zip);
    let styles=cell_styles(zip)?;
    let mut workbook=workbook_info(zip)?;
    if workbook.sheets.is_empty(){
        let mut names:Vec<_>=zip.file_names().filter(|p|p.starts_with("xl/worksheets/")&&p.ends_with(".xml")&&!p.contains("/_rels/")).map(str::to_owned).collect();names.sort();
        workbook.sheets=names.into_iter().map(|path|Sheet{name:path.clone(),path}).collect();
    }
    let mut output=String::new();
    for sheet in workbook.sheets{
        output.push_str(&format!("\n[工作表 {}]\n",sheet.name));
        let xml=read_zip(zip,&sheet.path)?;let mut r=Reader::from_str(&xml);
        let mut state=CellState::default();
        loop{match r.read_event().map_err(|_|"表格结构损坏")?{
            Event::Start(e) if local(e.name().as_ref())==b"c"=>{
                state=CellState{in_cell:true,..CellState::default()};
                for a in e.attributes(){let a=a.map_err(|_|"表格字段损坏")?;let value=a.decode_and_unescape_value(r.decoder()).map_err(|_|"表格编码损坏")?.into_owned();match a.key.as_ref(){b"t"=>state.kind=value,b"r"=>state.coordinate=value,b"s"=>state.style=value.parse().unwrap_or(0),_=>{}}}
            },
            Event::Start(e) if state.in_cell&&local(e.name().as_ref())==b"f"=>state.in_formula=true,
            Event::End(e) if state.in_cell&&local(e.name().as_ref())==b"f"=>state.in_formula=false,
            Event::Start(e) if state.in_cell&&local(e.name().as_ref())==b"v"=>state.in_value=true,
            Event::End(e) if state.in_cell&&local(e.name().as_ref())==b"v"=>state.in_value=false,
            Event::Start(e) if state.in_cell&&local(e.name().as_ref())==b"t"=>state.in_text=true,
            Event::End(e) if state.in_cell&&local(e.name().as_ref())==b"t"=>state.in_text=false,
            Event::Text(e) if state.in_cell=>{
                let decoded=e.unescape().map_err(|_|"表格文字损坏")?;
                if state.in_formula{state.formula.push_str(&decoded)}
                else if state.in_value{state.cached.push_str(&decoded)}
                else if state.in_text{state.inline.push_str(&decoded)}
            },
            Event::End(e) if state.in_cell&&local(e.name().as_ref())==b"c"=>{
                let text=cell_text(&state,&shared,&styles,workbook.date_1904);
                if !text.is_empty(){output.push_str(&format!("{}: {}\t",state.coordinate,text));}
                state.in_cell=false;
            },
            Event::End(e) if local(e.name().as_ref())==b"row"=>output.push('\n'),Event::Eof=>break,_=>{}
        }if output.len()>TEXT_LIMIT{return Err("表格内容过多，请按工作表拆分".into())}}
    }Ok(output)
}

fn u32_at(data:&[u8],at:usize)->Result<u32>{Ok(u32::from_le_bytes(data.get(at..at+4).ok_or("PPT 记录越界")?.try_into().map_err(|_|"PPT 记录损坏")?))}
struct Record<'a>{kind:u16,instance:u16,container:bool,body:&'a[u8],next:usize}
fn record(data:&[u8],at:usize)->Result<Record<'_>>{
    let head=data.get(at..at+8).ok_or("PPT 记录头损坏")?;let options=u16::from_le_bytes([head[0],head[1]]);let len=u32_at(data,at+4)? as usize;let next=at.checked_add(8).and_then(|n|n.checked_add(len)).ok_or("PPT 记录长度无效")?;
    Ok(Record{kind:u16::from_le_bytes([head[2],head[3]]),instance:options>>4,container:options&15==15,body:data.get(at+8..next).ok_or("PPT 内容不完整")?,next})
}
fn text_records(data:&[u8],depth:usize,out:&mut Vec<String>)->Result<()>{
    if depth>40{return Err("PPT 嵌套结构过深".into())}let mut at=0;
    while at+8<=data.len(){let r=record(data,at)?;at=r.next;
        if r.kind==4000{if r.body.len()%2!=0{return Err("PPT 中文文字编码损坏".into())}out.push(String::from_utf16(&r.body.chunks_exact(2).map(|p|u16::from_le_bytes([p[0],p[1]])).collect::<Vec<_>>()).map_err(|_|"PPT 文字编码损坏")?)}
        else if r.kind==4008{out.push(encoding_rs::WINDOWS_1252.decode(r.body).0.into_owned())}
        else if r.container||r.kind==0xF00D{text_records(r.body,depth+1,out)?}
    }Ok(())
}
fn legacy_ppt(data:&[u8])->Result<String>{
    let mut file=cfb::CompoundFile::open(Cursor::new(data)).map_err(|_|"不是有效的 PPT；请确认扩展名或另存为 PPTX")?;
    let mut current=Vec::new();file.open_stream("/Current User").map_err(|_|"PPT 缺少当前版本信息")?.take(1024*1024).read_to_end(&mut current).map_err(|_|"PPT 版本信息无法读取")?;
    let mut doc=Vec::new();file.open_stream("/PowerPoint Document").map_err(|_|"PPT 已加密或缺少正文")?.take(256*1024*1024+1).read_to_end(&mut doc).map_err(|_|"PPT 正文无法读取")?;
    let mut offset=u32_at(&current,16)? as usize;let mut seen=HashSet::new();let mut persist=HashMap::new();let mut doc_id=None;
    while offset!=0{if !seen.insert(offset)||seen.len()>10000{return Err("PPT 编辑记录损坏".into())}let edit=record(&doc,offset)?;if edit.kind!=4085{return Err("PPT 当前版本记录无效".into())}if doc_id.is_none(){doc_id=Some(u32_at(edit.body,16)?)}
        let directory=record(&doc,u32_at(edit.body,12)? as usize)?;if directory.kind!=6002{return Err("PPT 对象索引无效或已加密".into())}let mut at=0;
        while at<directory.body.len(){let entry=u32_at(directory.body,at)?;at+=4;let first=entry&0xFFFFF;let count=entry>>20;if count==0{return Err("PPT 对象索引为空".into())}for i in 0..count{let location=u32_at(directory.body,at)? as usize;at+=4;persist.entry(first+i).or_insert(location);}};
        offset=u32_at(edit.body,8)? as usize;
    }
    let document=record(&doc,*persist.get(&doc_id.ok_or("PPT 没有文档索引")?).ok_or("PPT 文档对象缺失")?)?;if document.kind!=1000{return Err("PPT 文档对象无效".into())}
    let(mut at,mut output,mut page,mut notes)=(0,String::new(),0,0);
    while at+8<=document.body.len(){let list=record(document.body,at)?;at=list.next;if list.kind!=4080||![0,2].contains(&list.instance){continue}
        let mut pos=0;let mut groups:Vec<(u32,Vec<String>)>=Vec::new();
        while pos+8<=list.body.len(){let item=record(list.body,pos)?;let start=pos;pos=item.next;if item.kind==1011{groups.push((u32_at(item.body,0)?,Vec::new()))}else if let Some((_,text))=groups.last_mut(){text_records(&list.body[start..pos],0,text)?}}
        for (id,mut text)in groups{if list.instance==0{page+=1;output.push_str(&format!("\n[幻灯片 {page}]\n"));}else{notes+=1;output.push_str(&format!("\n[PPT 备注区 {notes}，独立编号]\n"));}if let Some(location)=persist.get(&id){let slide=record(&doc,*location)?;text_records(slide.body,0,&mut text)?}let mut unique=HashSet::new();for t in text{let t=t.trim_matches('\0').trim();if !t.is_empty()&&unique.insert(t.to_string()){output.push_str(t);output.push('\n')}}if output.len()>TEXT_LIMIT{return Err("PPT 文字过多，请拆分课件".into())}}
    }
    if page==0{return Err("PPT 没有可读取的幻灯片，请另存为 PPTX 后重试".into())}Ok(output)
}

pub fn extract(data:&[u8],extension:&str)->Result<String>{
    let mut coverage=None;
    let text=if extension=="ppt"{legacy_ppt(data)?}else{
        let mut zip=zip::ZipArchive::new(Cursor::new(data)).map_err(|_|"课件无法解压，可能已加密、损坏或扩展名不匹配")?;
        match extension{
            "pptx"|"pptm"=>presentation(&mut zip),
            "docx"=>{coverage=Some("DOCX 正文与表格文字；未读取页眉、页脚、脚注、尾注、批注及嵌入图片，Word 自动编号可能缺失");xml_text(&read_zip(&mut zip,"word/document.xml")?)},
            "xlsx"|"xlsm"=>spreadsheets(&mut zip),
            "odt"|"odp"|"ods"=>xml_text(&read_zip(&mut zip,"content.xml")?),
            _=>Err("不支持此 Office 格式".into())
        }?
    };
    let useful=text.lines().any(|line|{let s=line.trim();!s.is_empty()&&!s.starts_with("[幻灯片 ")&&s!="[本页备注]"&&!s.starts_with("[PPT 备注区 ")&&!s.starts_with("[工作表 ")&&!s.starts_with("[阅读范围：")});
    if !useful{return Err("课件没有可提取的正文，可能是纯图片课件；可用课件切片或页面截图直接向视觉模型提问".into())}
    Ok(match coverage{Some(note)=>format!("[阅读范围：{note}]\n{text}"),None=>text})
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn zip_bytes(files:&[(&str,&str)])->Vec<u8>{
        let mut writer=zip::ZipWriter::new(Cursor::new(Vec::new()));
        for(name,body)in files{
            writer.start_file(*name,zip::write::FileOptions::default()).unwrap();
            writer.write_all(body.as_bytes()).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    #[test]
    fn xlsx_keeps_formula_cache_separate_real_sheet_order_dates_and_percentages(){
        let workbook=r#"<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="年终统计" sheetId="1" r:id="rId2"/><sheet name="目录" sheetId="2" r:id="rId1"/></sheets></workbook>"#;
        let rels=r#"<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>"#;
        let styles=r#"<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="10"/><xf numFmtId="14"/></cellXfs></styleSheet>"#;
        let sheet1=r#"<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row></sheetData></worksheet>"#;
        let sheet2=r#"<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><f>SUM(B1:B2)</f><v>3</v></c><c r="B1" s="1"><v>0.125</v></c><c r="C1" s="2"><v>45292</v></c></row></sheetData></worksheet>"#;
        let shared=r#"<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>课程目录</t><rPh sb="0" eb="2"><t>ke</t></rPh></si></sst>"#;
        let bytes=zip_bytes(&[("xl/workbook.xml",workbook),("xl/_rels/workbook.xml.rels",rels),("xl/styles.xml",styles),("xl/sharedStrings.xml",shared),("xl/worksheets/sheet1.xml",sheet1),("xl/worksheets/sheet2.xml",sheet2)]);
        let text=extract(&bytes,"xlsx").unwrap();
        assert!(text.find("[工作表 年终统计]").unwrap()<text.find("[工作表 目录]").unwrap());
        assert!(text.contains("A1: 课程目录"));
        assert!(!text.contains("ke\t"));
        assert!(text.contains("A1: 3 [公式=SUM(B1:B2)]"));
        assert!(text.contains("B1: 12.50%"));
        assert!(text.contains("C1: 2024-01-01"));
    }

    #[test]
    fn docx_reports_its_text_coverage_and_separates_cells(){
        let document=r#"<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>正文</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>左</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>右</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>"#;
        let bytes=zip_bytes(&[("word/document.xml",document)]);
        let text=extract(&bytes,"docx").unwrap();
        assert!(text.starts_with("[阅读范围：DOCX"));
        assert!(text.contains("正文"));
        assert!(text.contains("左\t")||text.contains("左\n\t"));
        assert!(text.contains("右"));
    }
}
