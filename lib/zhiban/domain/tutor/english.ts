import { requireAcademic } from '../academic/model';
import type { Content } from '../quiz/model';

// Authored, synthetic examples only. Never include the answer key in the student bundle.
type Exercise = [string, string, string];
const examples: Record<string, Exercise[]> = {
  基础诊断: [
    ['The temperature rose. What happened?', 'It increased.', 'It stayed the same.'],
    ['She ___ the meter every morning.', 'checks', 'check'],
    ['The office closes at six. Can you enter at seven that evening?', 'No.', 'Yes.'],
    [
      'Please check the label before opening. What comes first?',
      'Check the label.',
      'Open the package.',
    ],
  ],
  词汇: [
    [
      'The meeting was postponed. Choose the closest meaning.',
      'Moved to a later time.',
      'Cancelled permanently.',
    ],
    ['We must verify the figures. What must we do?', 'Check their accuracy.', 'Hide them.'],
    ['The machine is idle. What does idle mean here?', 'Not operating.', 'Working faster.'],
    [
      'The workshop resumed at noon after a break. It ___ at noon.',
      'started again',
      'closed for the day',
    ],
  ],
  语法: [
    ['Last Friday we ___ the report.', 'sent', 'send'],
    ['If the office is closed tomorrow, I ___ on Monday.', 'will return', 'returned'],
    ['Each of the workers ___ a badge.', 'has', 'have'],
    ['The new forms ___ by the manager yesterday.', 'were signed', 'are signing'],
  ],
  阅读理解: [
    [
      'Notice: Orders placed after noon ship tomorrow. When will a 2 pm order ship?',
      'Tomorrow.',
      'Today.',
    ],
    [
      'The evening class starts at eight. Join ten minutes early. When should you join?',
      '7:50 pm.',
      '8:10 pm.',
    ],
    [
      'Only staff with a booking may use this room. Li has no booking. Can Li use it?',
      'No.',
      'Yes.',
    ],
    [
      'Use the stairs while the lift is being repaired. Why use the stairs?',
      'The lift is under repair.',
      'The stairs are being repaired.',
    ],
  ],
  长难句: [
    ['The report that we sent on Friday has arrived. What arrived?', 'The report.', 'Friday.'],
    [
      'Although the order was late, the customer kept it. What did the customer do?',
      'Kept the order.',
      'Returned the order.',
    ],
    ['The clerk who called after lunch left a message. What is the main verb?', 'left', 'called'],
    [
      'When the room that we booked was ready, we started the meeting. What did we start?',
      'The meeting.',
      'The booking.',
    ],
  ],
  综合模拟: [
    ['A record fell from 20 to 18. Which word describes the change?', 'Decrease.', 'Increase.'],
    ['Yesterday the operator ___ both readings.', 'recorded', 'records'],
    [
      'The log that the supervisor signed was missing. What was missing?',
      'The log.',
      'The supervisor.',
    ],
    [
      'Handover: please check meter B first, then email the result. What is the second step?',
      'Email the result.',
      'Check meter B.',
    ],
  ],
};
export function englishDraft(topic: unknown): Content {
  requireAcademic(typeof topic === 'string' && Object.hasOwn(examples, topic));
  return {
    type: 'quiz',
    questions: examples[topic].map(([question, correct, other], i) => {
      const flip = (i + topic.length) % 3 !== 0;
      return {
        id: 'general-' + (i + 1),
        type: 'single',
        question,
        options: [
          { value: 'A', label: flip ? other : correct },
          { value: 'B', label: flip ? correct : other },
        ],
        answer: [flip ? 'B' : 'A'],
        points: 1,
      };
    }),
  };
}
