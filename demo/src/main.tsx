import './compat';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import {ErrorBoundary} from './ErrorBoundary';
import './styles.css';
import './adaptive.css';
import './reading.css';
import './experience.css';
import './refined.css';
import './theme.css';
import './mobilePolish.css';
import './studyExperience.css';
import './learningFlow.css';
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><ErrorBoundary><App /></ErrorBoundary></React.StrictMode>);

import './chatFocus.css';
import './controlPolish.css';
import './studyPolish.css';
import './iteration.css';
import './cloud/cloudWeb.css';
import './motionPolish.css';
import './compactWeb.css';
import './touchDetails.css';
import './composerPlayer.css';

if (typeof document !== 'undefined') {
  const root = document.documentElement;
  root.dataset.inputMode = 'pointer';
  const setPointer = () => {
    if (root.dataset.inputMode !== 'pointer') root.dataset.inputMode = 'pointer';
  };
  const setKeyboard = (event: KeyboardEvent) => {
    if (
      event.key === 'Tab' ||
      event.key === 'ArrowUp' ||
      event.key === 'ArrowDown' ||
      event.key === 'ArrowLeft' ||
      event.key === 'ArrowRight'
    ) {
      if (root.dataset.inputMode !== 'keyboard') root.dataset.inputMode = 'keyboard';
    }
  };
  window.addEventListener('pointerdown', setPointer, { passive: true, capture: true });
  window.addEventListener('touchstart', setPointer, { passive: true, capture: true });
  window.addEventListener('keydown', setKeyboard, { passive: true, capture: true });
}
