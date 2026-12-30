import { test } from 'node:test';
import { auditCases, html } from './audit-cases.js';

test('label-consistency ignores a keyboard shortcut beside the label', () => auditCases('label-shortcut', 'label-consistency', [
  { name: 'symbol shortcut', html: html('', '<button aria-label="Search"><span>Search</span><span>⌘</span><span>K</span></button>'), expected: [] },
  { name: 'word shortcut', html: html('', '<button aria-label="Search">Search <span>Ctrl K</span></button>'), expected: [] },
  { name: 'key element', html: html('', '<button aria-label="Search">Search <kbd>/</kbd></button>'), expected: [] },
  { name: 'different name', html: html('', '<button aria-label="Find">Search <span>⌘K</span></button>'), expected: ['failed'] },
  { name: 'other visible text', html: html('', '<button aria-label="Search">Search orders</button>'), expected: ['failed'] },
]));
