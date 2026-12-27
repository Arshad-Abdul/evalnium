export type NetCategoryKey = 'UR' | 'EWS' | 'OBC' | 'SC' | 'ST';

export interface UgcNetCutoffRow {
  cycle: string;
  year: number;
  scoringScale: 'marks_300' | 'percentage';
  note?: string;
  jrf: Record<NetCategoryKey, number>;
  assistantProfessor: Record<NetCategoryKey, number>;
  phdOnly?: Record<NetCategoryKey, number>;
}

/**
 * Historical UGC NET Library & Information Science (Subject Code 59) Cutoff Reference Benchmarks.
 * Marks are out of 300 (Paper 1: 100 marks + Paper 2 LIS: 200 marks; 150 Qs × 2 marks, zero negative marking).
 * Early percentage cycles are expressed on the equivalent 300-mark scale for direct comparison alongside %.
 * Always cross-verify shift-normalized final notices on ugcnet.nta.ac.in.
 */
export const UGC_NET_LIS_CUTOFFS: UgcNetCutoffRow[] = [
  {
    cycle: 'December 2024',
    year: 2024,
    scoringScale: 'marks_300',
    note: '3-tier NTA format (JRF, Assistant Professor, Admission to PhD)',
    jrf: { UR: 192, EWS: 178, OBC: 176, SC: 162, ST: 156 },
    assistantProfessor: { UR: 168, EWS: 152, OBC: 150, SC: 138, ST: 134 },
    phdOnly: { UR: 146, EWS: 132, OBC: 132, SC: 122, ST: 118 },
  },
  {
    cycle: 'June 2024 (Re-Exam CBT)',
    year: 2024,
    scoringScale: 'marks_300',
    note: 'First cycle introducing Category-3 (PhD Admission Only) cutoff',
    jrf: { UR: 188, EWS: 174, OBC: 172, SC: 158, ST: 152 },
    assistantProfessor: { UR: 164, EWS: 148, OBC: 148, SC: 136, ST: 130 },
    phdOnly: { UR: 142, EWS: 128, OBC: 128, SC: 118, ST: 116 },
  },
  {
    cycle: 'December 2023',
    year: 2023,
    scoringScale: 'marks_300',
    note: 'Single-shift raw marks out of 300',
    jrf: { UR: 186, EWS: 174, OBC: 170, SC: 158, ST: 154 },
    assistantProfessor: { UR: 164, EWS: 148, OBC: 148, SC: 136, ST: 132 },
  },
  {
    cycle: 'June 2023',
    year: 2023,
    scoringScale: 'marks_300',
    note: 'Single-shift raw marks out of 300',
    jrf: { UR: 184, EWS: 170, OBC: 168, SC: 154, ST: 150 },
    assistantProfessor: { UR: 160, EWS: 144, OBC: 144, SC: 132, ST: 128 },
  },
  {
    cycle: 'December 2022',
    year: 2022,
    scoringScale: 'marks_300',
    note: 'Single-shift raw marks out of 300',
    jrf: { UR: 182, EWS: 170, OBC: 166, SC: 154, ST: 148 },
    assistantProfessor: { UR: 160, EWS: 144, OBC: 144, SC: 132, ST: 126 },
  },
  {
    cycle: 'Dec 2021 & June 2022 (Merged)',
    year: 2022,
    scoringScale: 'marks_300',
    note: 'Merged pandemic cycle — slightly higher competition',
    jrf: { UR: 186, EWS: 172, OBC: 170, SC: 156, ST: 152 },
    assistantProfessor: { UR: 164, EWS: 148, OBC: 146, SC: 134, ST: 130 },
  },
  {
    cycle: 'Dec 2020 & June 2021 (Merged)',
    year: 2021,
    scoringScale: 'marks_300',
    note: 'Equivalent marks out of 300 (60.67% JRF UR · 54.00% NET UR)',
    jrf: { UR: 182, EWS: 168, OBC: 166, SC: 154, ST: 148 },
    assistantProfessor: { UR: 162, EWS: 146, OBC: 144, SC: 132, ST: 128 },
  },
  {
    cycle: 'June 2020',
    year: 2020,
    scoringScale: 'marks_300',
    note: 'Equivalent marks out of 300 (59.33% JRF UR · 53.33% NET UR)',
    jrf: { UR: 178, EWS: 164, OBC: 162, SC: 150, ST: 146 },
    assistantProfessor: { UR: 160, EWS: 144, OBC: 142, SC: 130, ST: 126 },
  },
];

export const NET_CATEGORY_META: Record<NetCategoryKey, { label: string; short: string }> = {
  UR: { label: 'Unreserved (General)', short: 'UR' },
  EWS: { label: 'EWS', short: 'EWS' },
  OBC: { label: 'OBC-NCL', short: 'OBC-NCL' },
  SC: { label: 'SC', short: 'SC' },
  ST: { label: 'ST', short: 'ST' },
};
