export type LisResourceType = string;

export type LisResourceLayout =
  | 'split_explorer'
  | 'catalogue_grid'
  | 'full_cards'
  | 'accordion'
  | 'compact_list'
  | 'media_grid'
  | 'timeline'
  | 'revision_grid';

export interface LisResourceTypeDef {
  slug: string;
  label: string;
  layout: LisResourceLayout;
  sortOrder: number;
  isSystem: boolean;
}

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
