import {buildSync} from 'esbuild';
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const mod={};
new Function('module',buildSync({entryPoints:['src/domain.ts'],bundle:true,write:false,format:'cjs'}).outputFiles[0].text)(mod);
const {courses,createAssignments}=mod.exports;
const videos=JSON.parse(readFileSync('src/ocwLectures.json','utf8')).map(v=>{
  const {lines,credit,license}=JSON.parse(readFileSync('public/media/ocw/'+v.captions,'utf8'));
  if(!lines.length || !courses.some(c=>c.id===v.courseId)) throw Error(v.assignmentId);
  return {id:'ocw-'+v.assignmentId,courseId:v.courseId,title:v.lectureTitle,teacher:v.teacher,
    durationSec:v.durationSec,chapters:v.chapters,source:v.url,credit,license,lines};
});
const path='../cloud-server/seed_data/demo_student.json';
writeFileSync(path,JSON.stringify({courses,assignments:createAssignments(0),videos}),'utf8');
const data=JSON.parse(readFileSync(path,'utf8'));
if(data.courses[0].name!=='计算机网络'||JSON.stringify(data).includes('\uFFFD')) throw Error('invalid seed encoding');
console.log(data.courses.length,data.assignments.length,data.videos.length,data.videos.reduce((n,v)=>n+v.lines.length,0));
