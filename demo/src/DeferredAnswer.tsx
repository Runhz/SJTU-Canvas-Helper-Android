import { lazy, Suspense, type ComponentProps } from 'react';

const Answer = lazy(() => import('./RichAnswer').then(module => ({default: module.RichAnswer})));
const Preview = lazy(() => import('./NotePreview').then(module => ({default: module.NotePreview})));

export function RichAnswer(props: ComponentProps<typeof Answer>) {
  return <Suspense fallback={<div className="rich-answer" aria-busy="true">{props.text}</div>}>
    <Answer {...props}/>
  </Suspense>;
}

// Load the export controls and formatted document together so a download can
// never snapshot the loading placeholder instead of the rendered math.
export function NotePreview(props: ComponentProps<typeof Preview>) {
  return <Suspense fallback={<span role="status">正在打开笔记…</span>}>
    <Preview {...props}/>
  </Suspense>;
}
