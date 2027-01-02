import type { Page, Locator } from 'playwright';
import type { createVisibility } from './visibility.js';
import type { auditAccessibility } from './accessibility.js';
import type { audit } from './audit.js';
import type { finding } from './report.js';

declare const page: Page;

export type RuleId = (typeof import('./index.js').ruleIds)[number];
export interface Policy {
  fonts: string[];
  fontSizes: number[];
  typeRules: { selector: string; sizes: number[] }[];
  minControlSize: number;
  controlSizeRules: { selector: string; minSize: number; minViewportWidth?: number; maxViewportWidth?: number }[];
  minControlGap: number;
  controlGapRules: { selector: string; minGap: number }[];
  minControlInset: number;
  minControlContentGap: number;
  controlContainers: string[];
  contentInsetRules: { selector: string; contentSelector: string; insets: Partial<Record<'left' | 'top' | 'right' | 'bottom', number>> }[];
  iconSizeRules: { selector: string; sizes: number[] }[];
  fullImageSelectors: string[];
  minLayoutGap: number;
  alignmentRules: { selector: string; itemSelector: string; alignment: 'start' | 'center' | 'end' }[];
  layoutSeparationRules: {
    selector: string;
    before: string;
    after: string;
    axis: 'horizontal' | 'vertical';
    minGap: number;
    maxGap?: number;
  }[];
  bannedCopy: string[];
  viewports: { width: number; height: number }[];
  colorSchemes: ('light' | 'dark')[];
  exceptions: { selector: string; rules: RuleId[]; reason: string }[];
}
export type Status = 'passed' | 'failed' | 'unresolved';
export interface PageCheckOptions {
  scope?: readonly string[];
  identityAttribute?: `data-${string}`;
  readyTimeout?: number;
}
export interface FindingDetails {
  /** Tags and classes of the element and its nearest ancestors. Elements from one template share it. */
  pattern?: string;
  /** Computed text color before opacity. */
  textColor?: string;
  elementKey?: string;
  relatedElementKey?: string;
  viewport?: Policy['viewports'][number];
  selector?: string;
  relatedSelector?: string;
  status?: Status;
  category?: 'accessibility' | 'design';
  sourceRule?: string;
  helpUrl?: string;
  documentUrl?: string;
  framePath?: string;
  phase?: string;
  focusSelector?: string;
  outcomeSelector?: string;
  contrastRatio?: number;
  requiredContrastRatio?: number;
  foreground?: string;
  background?: string;
  state?: string;
}
export interface Finding extends FindingDetails {
  rule: RuleId;
  selector: string;
  message: string;
  actual: string;
  expected: string;
  fix: string;
}
export interface SuppressedFinding { rule: RuleId; selector: string; reason: string; state?: string }
export interface InteractionCheck extends FindingDetails { rule: RuleId; selector: string; status: Status }
export interface TooltipCoverage { checked: { trigger: string; tooltip: string }[]; unmeasured: { selector: string; reason: string }[] }
export interface AccessibilityCoverage { tooltips?: TooltipCoverage; pageRules: RuleId[]; interactionRules: string; interactions?: InteractionCheck[] }
export interface FrameLocation { url: string; name: string; path: string }
export interface FrameCoverage {
  checked: FrameLocation;
  omitted: FrameLocation[];
}
export interface FindingOccurrence {
  selector: string;
  elementKey?: string;
  state?: string;
  viewport?: Policy['viewports'][number];
  colorScheme?: 'light' | 'dark';
  actual: string;
}
export interface FindingGroup { finding: Finding; elements: number; occurrences: FindingOccurrence[] }
export interface FindingCounts { occurrences: number; problems: number; failed: number; unresolved: number }
export interface FindingSummary extends FindingCounts {
  byRule: (FindingCounts & { rule: RuleId })[];
  groups: FindingGroup[];
}
export interface PageReport {
  scope?: readonly string[];
  frameCoverage: FrameCoverage;
  findings: Finding[];
  suppressed: SuppressedFinding[];
  accessibilityCoverage: AccessibilityCoverage;
  elements: number;
  controls: number;
  insetControls: number;
  controlContentCoverage: { checked: number; unmeasured: { selector: string; reason: string }[] };
  numericElements: number;
  alignmentGroups: number;
  radiusContracts: number;
}
export interface StateReport extends PageReport { name: string; url: string; viewport?: Policy['viewports'][number] }
export interface InteractionReport { findings: Finding[]; suppressed: SuppressedFinding[]; checks: InteractionCheck[]; states: StateReport[] }
export interface UrlReport {
  summary: FindingSummary;
  url: string;
  rules: readonly RuleId[];
  runs: (Omit<PageReport, 'findings'> & { viewport: Policy['viewports'][number]; colorScheme: 'light' | 'dark'; states: StateReport[] })[];
  findings: (Finding & { viewport: Policy['viewports'][number]; colorScheme: 'light' | 'dark' })[];
}
export type AddFinding = (rule: RuleId, element: Element, actual: string, expected: string, fix: string, related?: Element | null, details?: FindingDetails) => void;
export type Key = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End' | 'Enter' | 'Space' | 'Escape' | 'Tab' | 'Shift+Tab';
export interface CheckedState { selector: string; value: boolean | 'mixed' }
export interface TabStep { key: Key; focus: string; selected: string }
export interface MenuStep { key: Key; focus: string; checked?: CheckedState[]; outcome?: string; expectedText?: string }
export interface Tabs { selector: string; steps: TabStep[] }
export interface Menu { selector: string; open?: string; openKey?: 'Enter' | 'Space' | 'ArrowDown' | 'ArrowUp'; steps: MenuStep[] }
export interface Ready { selector: string; state?: 'visible' | 'hidden'; expectedText?: string }
export type Bound = 'x' | 'y' | 'width' | 'height';
export interface StableBounds { selector: string; properties?: Bound[]; tolerance?: number }
export type NamedState = { name: string; selector: string; ready: Ready; stableBounds?: StableBounds[] } & ({ action: 'click' | 'hover' } | { action: 'fill'; value: string } | { action: 'press'; key: string });
export interface InteractionPlan {
  focus: { selector: string }[];
  buttons: { selector: string; key: 'Enter' | 'Space'; outcome: string; expectedText: string }[];
  tooltips: { trigger: string; tooltip?: string }[];
  dialogs: { open: string; dialog: string; close: string; returnFocus?: string }[];
  tabs: Tabs[];
  menus: Menu[];
  states: NamedState[];
  timeout: number;
  maxTabStops: number;
}
export interface CheckOptions { ready?: string; timeout?: number; interactions?: Partial<InteractionPlan> }
export type Visibility = ReturnType<typeof createVisibility>;
export type RecordCheck = (rule: RuleId, selector: string, passed: boolean, actual: string | undefined, expected: string, fix: string, details?: FindingDetails) => Promise<void>;
export type Wait = <Arg>(fn: Parameters<typeof page.waitForFunction<unknown, Arg>>[0], argument: Arg) => Promise<boolean>;
export interface WidgetHelpers {
  target: (selector: string) => Promise<Locator>;
  record: RecordCheck;
  wait: Wait;
  reach: (locator: Locator) => Promise<boolean>;
  shown: (selector: string) => Promise<boolean>;
  hidden: (selector: string) => Promise<boolean>;
  inspect: (name: string) => Promise<void>;
  createVisibility: typeof createVisibility;
}
export interface TextOverlap { selector: string; otherSelector: string; pixels: number }
export interface SvgContrast {
  selector: string;
  required: number;
  status: Status;
  reason?: string;
  contrastRatio?: number;
  fgColor?: string;
  bgColor?: string;
  pixels?: number;
}
export interface ContrastData { textColor?: string; expectedContrastRatio?: string; contrastRatio?: number; fgColor?: string; bgColor?: string }
// axe exposes these browser primitives at runtime but omits them from its public declarations.
export interface Color { alpha: number; parseString(value: string): Color; toHexString(): string; getRelativeLuminance(): number }
export interface AxeNode { element: Element; any: AxeCheck[]; all: AxeCheck[]; none: AxeCheck[]; failureSummary?: string }
export interface AxeCheck { id: string; message?: string; relatedNodes?: { element?: Element }[]; data?: ContrastData & { messageKey?: string; needsReview?: string } }
export interface AxeResult { id: string; nodes: AxeNode[]; description: string; help: string; helpUrl: string }
export interface AxeEngine {
  run(context: Document | { include: Element[] }, options: { runOnly: string[]; iframes: boolean; elementRef: boolean; rules?: Record<string, { enabled: boolean }>; resultTypes: string[] }): Promise<{ violations: AxeResult[]; incomplete: AxeResult[] }>;
  configure(options: { checks: { id: string; options: { ignoreUnicode: boolean; ignoreLength: boolean; ignorePseudo: boolean; boldValue: number; boldTextPt: number; largeTextPt: number; contrastRatio: { normal: { expected: number }; large: { expected: number } }; pseudoSizeThreshold: number; shadowOutlineEmMax: number; textStrokeEmMin: number } }[] }): void;
  _audit: { checks: Record<string, { evaluate(this: { data(value: unknown): void }, ...values: unknown[]): unknown }> };
  setup(document: Document): void;
  teardown(): void;
  reset(): void;
  utils: { getNodeFromTree(el: Element): object | null | undefined };
  commons: { aria: { getRole(el: Element, options: { fallback: boolean }): string | null }; dom: { isVisibleOnScreen(el: Element): boolean }; text: { visible(el: Element): string; accessibleText(el: Element, context?: { inLabelledByContext?: boolean }): string }; color: { Color: new () => Color; getBackgroundColor(el: Element): Color | null; getForegroundColor(el: Element, noScroll?: boolean, bgColor?: Color | null): Color | null; flattenColors(fg: Color, bg: Color): Color; getContrast(bg: Color, fg: Color): number } };
}
export interface AccessibilityInput { elements: Element[]; controls: Element[]; visible: Visibility['visible']; hasVisibleContent: Visibility['hasVisibleContent']; parent: Visibility['parent']; descendants: Visibility['descendants']; generatedTextStyles: Visibility['generatedTextStyles']; openModals: Visibility['openModals']; guardsFocus: Visibility['guardsFocus']; add: AddFinding; engine: AxeEngine }
export interface PageTools { contrast: AxeEngine; accessibility: typeof auditAccessibility; format: typeof finding; createVisibility: typeof createVisibility; audit: typeof audit }
export interface AuditInput { policy: Policy; contrast: AxeEngine; accessibility: typeof auditAccessibility; format: typeof finding; visibility: Visibility; svgContrast?: SvgContrast[]; textOverlaps?: TextOverlap[]; fades?: Element[]; strongest?: (on: boolean) => void }
