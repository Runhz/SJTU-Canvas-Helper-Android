import { expect, it } from 'vitest';
import {courses,createAssignments} from './domain';
import {getLectureRecording, matchingLessons,openCourses,originalRecordings,relatedOriginal,courseOriginals} from './lectureDemoData';

it('keeps each course, task, resource, transcript and lesson aligned',()=>{
  const tasks=createAssignments(Date.now());
  expect(courses.map(c=>c.id)).toEqual(['net','math','ml','ctrl','os']);
  expect(courses.map(c=>courseOriginals(c.id).length)).toEqual([3,3,3,3,2]);
  expect(tasks).toHaveLength(15);
  expect(tasks.some(t=>t.courseId==='theory')).toBe(false);
  for(const task of tasks){
    const course=courses.find(c=>c.id===task.courseId)!;
    expect(course.files.some(f=>f.id==='lesson_'+task.id)).toBe(true);
    expect(openCourses[course.id]).toBeDefined();
    const video=getLectureRecording(task.id);
    if(task.id==='a3')expect(video).toBeUndefined();
    else expect([video?.courseId,video?.task]).toEqual([task.courseId,task.title]);
  }
});

it('pairs each original with a distinct localized lesson and timestamps only inside its own course',()=>{
  expect(originalRecordings).toHaveLength(14);
  expect(new Set(originalRecordings.map(r=>r.slideVideoUrl)).size).toBe(14);
  expect(courseOriginals('theory')).toHaveLength(0);
  expect(relatedOriginal('a3')).toBeUndefined();
  for(const r of originalRecordings){
    expect(getLectureRecording(r.id)).toBe(r);
    expect(relatedOriginal(r.assignmentId)).toBe(r);
    expect(getLectureRecording(r.assignmentId)?.courseId).toBe(r.courseId);
    expect(r.original.url).toMatch(/^https:\/\/ocw\.mit\.edu\/courses\//);
    expect(r.slides).toHaveLength(4);
    r.slides.forEach((slide,i)=>{
      expect(slide.timeSec).toBeGreaterThan(r.slides[i-1]?.timeSec??-1);
      expect(slide.timeSec).toBeLessThan(r.durationSec);
    });
  }
  expect(matchingLessons('Grimson',new Set(['ml']))[0].recording.id).toBe('ocw-a11');
});
