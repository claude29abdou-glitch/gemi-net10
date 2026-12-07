// Single source for equipment state wording and colours (wording of the C1 sheet).
// Every list, badge, select, export and report reads its labels from here, so a term is
// changed in one place only. Arabic réforme vocabulary: « مقترح للصرف » / « تم صرفه »
// (never « مسقط » / « إسقاط »).
//
// tone: 'good' = OK, 'info' = neutral progress, 'warn' = action required,
//       'danger' = blocking, 'neutral' = closed / archived.

export const TECHNICAL_STATES = {
  Functional: { fr: 'Fonctionnel', ar: 'صالح للعمل', tone: 'good' },
  FunctionalWithReservation: { fr: 'Fonctionnel avec réserve', ar: 'صالح للعمل مع تحفظ', tone: 'warn' },
  BrokenDown: { fr: 'En panne', ar: 'عاطل', tone: 'danger' },
  UnderDiagnosis: { fr: 'En diagnostic', ar: 'قيد التشخيص', tone: 'warn' },
  UnderRepair: { fr: 'En réparation', ar: 'في التصليح', tone: 'warn' },
  Repaired: { fr: 'Réparé', ar: 'تم إصلاحه', tone: 'info' },
  OutOfService: { fr: 'Hors service', ar: 'خارج الخدمة', tone: 'danger' },
  NotRepairable: { fr: 'Non réparable', ar: 'غير قابل للتصليح', tone: 'danger' },
  // Equipment still held by the institution (in store or in service), proposed for réforme.
  ProposedForReform: { fr: 'Proposé à la réforme', ar: 'مقترح للصرف', tone: 'warn' },
  Reformed: { fr: 'Réformé', ar: 'تم صرفه', tone: 'neutral' },
};

export const LOGISTIC_STATES = {
  InStock: { fr: 'En stock (magasin)', ar: 'بالمخزن', tone: 'good' },
  InService: { fr: 'En service (déployé)', ar: 'في الخدمة (موزع)', tone: 'info' },
  Deployed: { fr: 'En service (déployé)', ar: 'في الخدمة (موزع)', tone: 'info' },
  AwaitingRepair: { fr: 'En attente de réparation', ar: 'في انتظار التصليح', tone: 'warn' },
  InInternalRepair: { fr: 'En réparation interne', ar: 'في التصليح الداخلي', tone: 'warn' },
  InExternalRepair: { fr: 'En réparation externe', ar: 'في التصليح الخارجي', tone: 'warn' },
  Reformed: { fr: 'Réformé', ar: 'تم صرفه', tone: 'neutral' },
};

// States a user may choose when editing an equipment record (order of the select).
export const EDITABLE_TECHNICAL_STATES = [
  'Functional', 'FunctionalWithReservation', 'BrokenDown', 'UnderDiagnosis', 'UnderRepair',
  'Repaired', 'NotRepairable', 'OutOfService', 'ProposedForReform',
];

// States an equipment can have when it comes back to the store with a C12 réintégration.
export const RETURN_TECHNICAL_STATES = ['Functional', 'OutOfService', 'NotRepairable', 'ProposedForReform'];

// Equipment that may be put on a réforme C11 (shown by « Candidats à la réforme »).
export const REFORM_CANDIDATE_STATES = ['OutOfService', 'NotRepairable', 'ProposedForReform'];

const pick = (table, code, lang) => {
  if (!code) return '—';
  const entry = table[code];
  return entry ? (lang === 'ar' ? entry.ar : entry.fr) : String(code);
};

export const technicalStateLabel = (code, lang = 'fr') => pick(TECHNICAL_STATES, code, lang);
// An unknown logistic code falls back to the technical wording (some old rows mix them).
export const logisticStateLabel = (code, lang = 'fr') => (
  LOGISTIC_STATES[code] ? pick(LOGISTIC_STATES, code, lang) : pick(TECHNICAL_STATES, code, lang)
);

export const technicalStateTone = (code) => TECHNICAL_STATES[code]?.tone || 'neutral';
export const logisticStateTone = (code) => (LOGISTIC_STATES[code] || TECHNICAL_STATES[code])?.tone || 'neutral';

// SQL list for « IN (...) » clauses, e.g. REFORM_CANDIDATE_STATES → 'OutOfService', 'NotRepairable', ...
export const sqlStateList = (states) => states.map((state) => `'${state.replace(/'/g, "''")}'`).join(', ');
