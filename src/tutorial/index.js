// The Learn screen: three tracks of lessons and the count drills. Loaded only when you open it.

import { h, toast } from '../ui/dom.js';
import { loadSave, storeSave, TABLES } from '../save.js';
import { TRACKS, LESSONS, lessonById } from './lessons.js';
import { LessonTable, Stopped } from './engine.js';
import { runDrills } from './drills.js';
import { OfflineGame } from '../game/offline.js';

export function openLessons(app) {
  const save = loadSave();
  const done = (id) => !!save.lessons[id];
  const tracks = TRACKS.map((t) => {
    const list = LESSONS.filter((l) => l.track === t.id);
    const n = list.filter((l) => done(l.id)).length;
    return h('section', {},
      h('h3', {}, `${t.title} `, h('span', { class: 'note' }, `${n}/${list.length}`)),
      h('p', { class: 'note' }, t.sub),
      h('div', { class: 'stack-list' }, list.map((l, k) => h('button', { class: 'big', 'data-lesson': l.id, onclick: () => runLesson(app, l.id) },
        h('span', {}, h('b', {}, `${k + 1}. ${l.title}`), h('small', {}, l.blurb)), h('span', { class: 'right' }, done(l.id) ? '✓' : '▶')))),
      t.id === 'advanced' ? h('button', { class: 'big primary', 'data-lesson': 'drills', onclick: () => runLesson(app, 'drills') },
        h('span', {}, h('b', {}, 'Count drills'), h('small', {}, `Ten spots: count the outs. Best ${save.drills.best}/10`)), h('span', { class: 'right' }, '▶')) : null);
  });
  app.show('learn', h('div', { class: 'box wide' },
    app.header('Learn', 'Pip the coach sits beside you. Hints are on in every lesson.'),
    ...tracks,
    h('div', { class: 'row end', style: { marginTop: '10px' } }, h('button', { class: 'btn', onclick: () => app.menu() }, 'Back'))));
}

async function runLesson(app, id) {
  const lesson = id === 'drills' ? { id: 'drills', title: 'Count drills' } : lessonById(id);
  app.endGame();
  const coach = await app.loadCoach();
  coach.always = true;
  coach.startLesson();
  app.hidePanel('playing');
  await app.stage.setView('table');
  let finished = false;
  try {
    if (lesson.practice) {
      await coach.say(lesson.intro);
      coach.hideBubble();
      const game = new OfflineGame(app, { mode: 'cash', table: TABLES[0], buyIn: 1000, difficulty: 'easy', practice: lesson.practice });
      app.game = game;
      await game.run();
      finished = !game.left && game.handsPlayed >= lesson.practice.hands;
    } else {
      const L = new LessonTable(app);
      L.lessonId = id;
      app.game = L;
      if (id === 'drills') await runDrills(L);
      else await lesson.run(L);
      finished = !L.stopped;
    }
  } catch (error) {
    if (!(error instanceof Stopped)) {
      console.error(error);
      toast(`The lesson stopped: ${error.message}`);
    }
  }
  coach.always = false;
  coach.hide();
  app.actions.hide();
  const stillHere = app.screen === 'playing' || app.screen === 'paused';
  app.game = null;
  if (finished && id !== 'drills') {
    const save = loadSave();
    save.lessons[id] = true;
    storeSave();
  }
  if (!stillHere) return;
  if (finished && id !== 'drills') {
    const k = LESSONS.findIndex((l) => l.id === id);
    const next = LESSONS[k + 1]?.track === lesson.track ? LESSONS[k + 1] : null;
    app.show('lesson-done', h('div', { class: 'box', 'data-lesson-done': id },
      app.header('Lesson done', lesson.title),
      h('p', {}, next ? `Next: ${next.title}.` : 'That’s the end of this track.'),
      h('div', { class: 'row end' },
        h('button', { class: 'chip-btn', onclick: () => { app.view.tidy(); openLessons(app); } }, 'Lessons'),
        next ? h('button', { class: 'btn', 'data-go': 'next-lesson', onclick: () => runLesson(app, next.id) }, 'Next lesson') : null)));
  } else {
    app.view.tidy();
    openLessons(app);
  }
}
