export type LisResourceType = 'book' | 'syllabus' | 'notes' | 'guide' | 'faq';

export interface LisResource {
  id: string;
  resourceType: LisResourceType;
  title: string;
  subtitle?: string;
  examTag: string;
  description: string;
  topics: string[];
  externalUrl?: string;
  imageUrl?: string;
  linkedQuizId?: string;
  linkedQuizIds?: string[];
  isFeatured: boolean;
  isPublished: boolean;
  sortOrder: number;
  createdAt?: string | null;
  updatedAt?: string | null;
}
