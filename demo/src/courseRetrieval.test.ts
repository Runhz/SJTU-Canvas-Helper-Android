import 'fake-indexeddb/auto';
import {expect,it,vi} from 'vitest';
vi.mock('./runtime',()=>({native:vi.fn(),NATIVE:true}));
vi.mock('./studyFileReader',()=>({readStudyIndexFile:vi.fn()}));
import * as runtime from './runtime';
import {buildCourseFile,retrieveCourse} from './courseRetrieval';
import {indexFile,pdfUnits} from './studyLibrary';
import {readStudyIndexFile} from './studyFileReader';

const course='7',scope='["account","identity"]';
const pdf=(id:string,name:string)=>({id,name,kind:'PDF',size:'1 MB',updated:'',raw:{id:Number(id),updatedAt:'revision-1',size:100}});
const signal=()=>new AbortController().signal;

it('reuses a versioned index and preserves real pages beyond the first pages',async()=>{
  const file=pdf('42','信号讲义.pdf');
  vi.mocked(readStudyIndexFile).mockResolvedValueOnce({id:'42',courseId:course,name:file.name,text:'[PDF 第 1 页]\r\n目录\r\n[PDF 第 51 页]\r\n\r\n[PDF 第 52 页]\r\n卷积和傅里叶变换',coverage:'',pages:80,preparedId:'file:42:revision-1:100'});
  await buildCourseFile(scope,course,file,signal(),vi.fn());
  await buildCourseFile(scope,course,file,signal(),vi.fn());
  expect(readStudyIndexFile).toHaveBeenCalledTimes(1);
  expect(pdfUnits('无法确定原始页码',80)).toEqual([{text:'无法确定原始页码'}]);
  const answer=await retrieveCourse(scope,course,'卷积和傅里叶变换',signal(),vi.fn());
  expect(answer.text).toContain('[信号讲义.pdf · 第 52 页]');
  expect(answer.documents[0].coverage).toContain('没有索引文字的页');
  expect(await retrieveCourse(scope,course,'无关随机输入',signal(),vi.fn()).catch(String)).toContain('未找到');
  await expect(retrieveCourse(scope,'8','傅里叶',signal(),vi.fn())).rejects.toThrow('还没有索引');
  await expect(retrieveCourse('["account","other"]',course,'傅里叶',signal(),vi.fn())).rejects.toThrow('还没有索引');
});

it('renders the requested scanned page, and never pretends other pages were seen',async()=>{
  const file=pdf('53','扫描题.pdf');
  const preparedId='file:53:revision-1:100';
  await indexFile(scope,course,file,'',{pages:100,preparedId});
  vi.mocked(runtime.native).mockResolvedValueOnce({image:'data:image/jpeg;base64,YQ=='});
  const answer=await retrieveCourse(scope,course,'扫描题.pdf 第 76 页',signal(),vi.fn());
  expect(runtime.native).toHaveBeenCalledWith('documentPage',{scope,id:preparedId,page:75,width:1000});
  expect(answer.documents).toMatchObject([{name:file.name,images:[{page:76}],coverage:expect.stringContaining('其余图像未读取')}]);
  await expect(retrieveCourse(scope,course,'扫描题.pdf 第 101 页',signal(),vi.fn())).rejects.toThrow('未找到');
  vi.mocked(runtime.native).mockRejectedValueOnce(Error('图像暂不可用'));
  await expect(retrieveCourse(scope,course,'扫描题.pdf 第 76 页',signal(),vi.fn())).rejects.toThrow('图像也未读到');
});
