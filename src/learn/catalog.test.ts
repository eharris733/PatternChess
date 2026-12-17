import { describe, expect, it } from 'vitest';
import { nextStudyChapter, studyBySlug, studyChapterKey, studyPath } from './catalog';

describe('study courses', () => {
  it('live under /courses/study', () => {
    expect(studyPath('caro-kann-for-black')).toBe('/courses/study/caro-kann-for-black');
    expect(studyPath('caro-kann-for-black', 'ch2')).toBe('/courses/study/caro-kann-for-black/ch2');
  });

  it('keep the old Learn chapter key, so earned chapters still count', () => {
    expect(studyChapterKey('italian', 'ch1')).toBe('italian/ch1');
  });

  it('resume at the first unfinished chapter', () => {
    const chapters = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(nextStudyChapter(chapters, new Set())).toBe('a');
    expect(nextStudyChapter(chapters, new Set(['a', 'c']))).toBe('b');
    expect(nextStudyChapter(chapters, new Set(['a', 'b', 'c']))).toBeNull();
  });

  it('never list a course lesson or demo (unlisted entries stay out of the index)', () => {
    expect(studyBySlug('caro-kann-foundations-d1')).toBeNull();
    expect(studyBySlug('hp-sicilian-pin-dzp2it')).toBeNull();
  });
});
