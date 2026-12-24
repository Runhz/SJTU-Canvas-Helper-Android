import catalog from './learningSkills.json';
import baseRules from './learningBase.md?raw';
export const learningSkills=catalog.skills;
export const learningSkillVersion=catalog.version;
export const learningSystemRules=baseRules;
const quickSkillIds=['explain','inventor','notes','recall','intelligence-ui','free-question'];
export const quickLearningSkills=learningSkills.filter(s=>quickSkillIds.includes(s.id)).sort((a,b)=>quickSkillIds.indexOf(a.id)-quickSkillIds.indexOf(b.id));
export const otherLearningSkills=learningSkills.filter(s=>!quickSkillIds.includes(s.id));
const starters:Record<string,string>={
  explain:'请解释当前播放位置的关键内容：先给直觉，再说明它解决了什么问题。',
  inventor:'请像发明家一样带我理解当前知识点：它为什么会被发明出来？先描述原来的问题，再一步步构造出结论。',
  notes:'请总结本堂的知识框架、重点和易错点，并保留已有时间点或页码。',
  recall:'请根据当前内容问我一个理解检查问题，等我回答后再反馈。',
  'intelligence-ui':'请用交互图解解释当前内容的关键结构，并在图后给出结论和适用条件。',
  'free-question':'请根据我的问题直接回答；先给结论，再给关键依据。',
};
export interface CustomLearningSkill {id:string;title:string;description:string;when:string;example:string;prompt:string;triggers:string[];sources:string[]}
const customKey=(scope:string)=>`canvas-custom-learning-skills-v1:${scope}`;
export function loadCustomSkills(scope='preview'):CustomLearningSkill[]{try{const value=JSON.parse(localStorage.getItem(customKey(scope))||'[]');return Array.isArray(value)?value.filter(s=>s&&typeof s.id==='string'&&s.id.startsWith('custom-')&&typeof s.title==='string'&&typeof s.prompt==='string'):[]}catch{return[]}}
export function saveCustomSkills(scope:string,skills:CustomLearningSkill[]){try{localStorage.setItem(customKey(scope),JSON.stringify(skills.slice(0,24)));}catch{/* Keep the current session usable when storage is unavailable. */}}
export function resolveLearningSkill(value:unknown,scope='preview'){const id=skillId(value);return learningSkills.find(s=>s.id===id)||loadCustomSkills(scope).find(s=>s.id===id)}
export function skillId(value:unknown){if(value==='none')return 'none';return typeof value==='string'&&(learningSkills.some(s=>s.id===value)||value.startsWith('custom-'))?value:'auto'}
export function automaticSkill(question:string){return learningSkills.find(s=>s.triggers.some(t=>question.toLowerCase().includes(t)))||learningSkills.find(s=>s.id==='explain')!}
export function skillLabel(value:unknown){const id=skillId(value);if(id==='none')return '关闭 Skill';if(id==='auto')return '自动选择';return learningSkills.find(s=>s.id===id)?.title||'自定义 Skill'}
export function skillStarter(value:unknown){return starters[skillId(value)]||''}
