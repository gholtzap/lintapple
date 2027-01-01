import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

// Letters that join make a word narrower than its separate letters. A word can also start with a mark that has no width.
const scripts: Record<string, string> = {
  Arabic: 'الكتاب الجديد متاح الآن', Persian: 'کتاب لینوکس و زندگی', Urdu: 'نئی کتاب دستیاب ہے', Hebrew: 'הספר החדש זמין עכשיו', Hindi: 'नई किताब उपलब्ध है', Bengali: 'নতুন বই পাওয়া যাচ্ছে',
  Tamil: 'புதிய புத்தகம் கிடைக்கிறது', Thai: 'หนังสือใหม่พร้อมแล้ว', Khmer: 'សៀវភៅថ្មីមានហើយ', Chinese: '新书现已上市', Korean: '새 책이 나왔습니다', Greek: 'Το νέο βιβλίο είναι διαθέσιμο', 'Arabic with a direction mark': '\u200fالكتاب الجديد',
};
const list = (text: string, color: string, tag = 'p') => html(`.item{color:${color}}`, Array.from({ length: 5 }, () => `<${tag} class="item">${text}</${tag}>`).join(''));
test('text-contrast measures text in each script', () => auditCases('script-contrast', 'text-contrast', Object.entries(scripts).flatMap(([name, text]) => [
  { name: `${name}, pale`, html: list(text, '#bbb'), expected: Array.from({ length: 5 }, () => 'failed' as const) },
  { name: `${name}, dark`, html: list(text, '#222'), expected: [] },
])));
test('text-contrast measures the other text in a font with joined letters', () => auditCases('script-font-contrast', 'text-contrast', [
  { name: 'English after Arabic', html: list(scripts.Arabic, '#222').replace('</body>', '').concat('<p style="color:#bbb">Release notes</p>'), expected: ['failed'] },
]));
