import type { CourseFile } from './domain';
const cloudFormats='pdf ppt pptx pptm doc docx odp odt rtf xlsx xlsm xls csv tsv ipynb md txt py c cpp h hpp java js ts tsx jsx m r tex sql json yaml yml xml html log rst srt vtt png jpg jpeg webp gif svg zip'.split(' ');
export const courseUploadAccept=cloudFormats.map(extension=>'.'+extension).join(',');
const textFormats=new Set([...cloudFormats,...'ods rs latex htm toml ini'.split(' ')]);
export function fileQuestionSupport(file:CourseFile):{supported:boolean;reason?:string}{
  const extension=(file.name.split('.').pop()||'').toLowerCase();
  if(!textFormats.has(extension))return {supported:false,reason:'此格式暂不支持预览提问'};
  const size=Number(file.raw?.size||0);if(size>256*1024*1024)return {supported:false,reason:'资料超过本机读取容量，请按章节拆分'};
  return {supported:true};
}
