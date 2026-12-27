export type MarcBlock =
  | '0XX'
  | '1XX'
  | '2XX'
  | '3XX'
  | '4XX'
  | '5XX'
  | '6XX'
  | '7XX'
  | '8XX';

export interface MarcTagEntry {
  tag: string;
  block: MarcBlock;
  name: string;
  repeatable: 'R' | 'NR';
  indicators: string;
  subfields: string;
  example: string;
  examTip?: string;
}

export interface DdcClassEntry {
  code: string;
  title: string;
  parentMain: string;
  note?: string;
  isLisHighlight?: boolean;
}

export interface DdcTableEntry {
  table: string;
  name: string;
  scope: string;
  examples: string;
}

export interface ColonFacetEntry {
  facet: string;
  symbol: string;
  symbolName: string;
  meaning: string;
  example: string;
}

export const MARC21_TAGS: MarcTagEntry[] = [
  // 0XX Control, Numbers & Codes
  { tag: '001', block: '0XX', name: 'Control Number', repeatable: 'NR', indicators: 'None', subfields: 'None (Control field)', example: '001 ocn894125670', examTip: '001–008 are fixed/control fields — they have NO indicators and NO subfield codes.' },
  { tag: '008', block: '0XX', name: 'Fixed-Length Data Elements (40 chars)', repeatable: 'NR', indicators: 'None', subfields: 'Positions 00–39 (Date, Place, Language 35–37)', example: '008 240115s2024    ii            001 0 eng d', examTip: 'Frequently asked in UGC NET: 008 has exactly 40 character positions (00–39).' },
  { tag: '010', block: '0XX', name: 'Library of Congress Control Number (LCCN)', repeatable: 'NR', indicators: 'Ind1: # | Ind2: #', subfields: '$a LCCN, $z Cancelled LCCN', example: '010 ## $a 2023041821' },
  { tag: '020', block: '0XX', name: 'International Standard Book Number (ISBN)', repeatable: 'R', indicators: 'Ind1: # | Ind2: #', subfields: '$a ISBN, $c Terms of availability/Price, $q Qualifying info, $z Cancelled', example: '020 ## $a 9788170001234 $q (hardcover) $c Rs. 650', examTip: 'Most frequently asked MARC 21 tag in KVS/NVS/UGC NET exams!' },
  { tag: '022', block: '0XX', name: 'International Standard Serial Number (ISSN)', repeatable: 'R', indicators: 'Ind1: Level of interest | Ind2: #', subfields: '$a ISSN, $l ISSN-L, $y Incorrect ISSN', example: '022 0# $a 0971-7544', examTip: '020 = ISBN (Books), 022 = ISSN (Serials/Journals).' },
  { tag: '024', block: '0XX', name: 'Other Standard Identifier (DOI, ISMN, UPC)', repeatable: 'R', indicators: 'Ind1: 7 (Source in $2) | Ind2: #', subfields: '$a Standard number, $2 Source (doi)', example: '024 7# $a 10.1000/182 $2 doi' },
  { tag: '040', block: '0XX', name: 'Cataloging Source', repeatable: 'NR', indicators: 'Ind1: # | Ind2: #', subfields: '$a Original agency, $b Language, $e Description conventions (rda)', example: '040 ## $a DLC $b eng $e rda $c DLC', examTip: '$e rda identifies an RDA-compliant bibliographic record.' },
  { tag: '041', block: '0XX', name: 'Language Code', repeatable: 'R', indicators: 'Ind1: 0/1 (Translation?) | Ind2: #', subfields: '$a Language of text, $h Original language', example: '041 1# $a hin $h eng' },
  { tag: '050', block: '0XX', name: 'Library of Congress Call Number (LCC)', repeatable: 'R', indicators: 'Ind1: 0/1 | Ind2: 0/4', subfields: '$a Classification number, $b Item number', example: '050 00 $a Z665 $b .R35 2006' },
  { tag: '080', block: '0XX', name: 'Universal Decimal Classification (UDC) Number', repeatable: 'R', indicators: 'Ind1: #/0/1 | Ind2: #', subfields: '$a UDC number, $2 Edition', example: '080 ## $a 025.45 $2 UDC' },
  { tag: '082', block: '0XX', name: 'Dewey Decimal Classification (DDC) Number', repeatable: 'R', indicators: 'Ind1: 0 (Full) / 1 (Abridged) | Ind2: 0/4', subfields: '$a Classification number, $b Item number, $2 Edition (23)', example: '082 04 $a 025.431 $b RAN $2 23', examTip: 'High-yield MCQ: 082 = DDC, 080 = UDC, 050 = LCC, 084 = Other (Colon Classification!).' },
  { tag: '084', block: '0XX', name: 'Other Classification Number (e.g., Colon Classification)', repeatable: 'R', indicators: 'Ind1: # | Ind2: #', subfields: '$a Classification number, $2 Source (cc)', example: '084 ## $a 2:51N3 $2 cc' },

  // 1XX Main Entry
  { tag: '100', block: '1XX', name: 'Main Entry — Personal Name', repeatable: 'NR', indicators: 'Ind1: 0 (Forename) / 1 (Surname) / 3 (Family) | Ind2: #', subfields: '$a Personal name, $d Dates, $e Relator term (author)', example: '100 1# $a Ranganathan, S. R. $q (Shiyali Ramamrita), $d 1892-1972, $e author.', examTip: 'Only ONE 1XX field is allowed per record (all 1XX fields are Non-Repeatable).' },
  { tag: '110', block: '1XX', name: 'Main Entry — Corporate Name', repeatable: 'NR', indicators: 'Ind1: 1 (Jurisdiction) / 2 (Direct order) | Ind2: #', subfields: '$a Corporate name, $b Subordinate unit', example: '110 2# $a Indian Library Association.' },
  { tag: '111', block: '1XX', name: 'Main Entry — Meeting / Conference Name', repeatable: 'NR', indicators: 'Ind1: 2 (Direct order) | Ind2: #', subfields: '$a Meeting name, $n Number, $d Date, $c Location', example: '111 2# $a CALIBER $n (14th : $d 2024 : $c Gandhinagar, India)' },
  { tag: '130', block: '1XX', name: 'Main Entry — Uniform Title', repeatable: 'NR', indicators: 'Ind1: Nonfiling chars (0–9) | Ind2: #', subfields: '$a Uniform title, $l Language', example: '130 0# $a Bhagavadgita. $l English.' },

  // 2XX Title, Edition, Imprint
  { tag: '240', block: '2XX', name: 'Uniform Title (Preferred Title)', repeatable: 'NR', indicators: 'Ind1: 0/1 | Ind2: Nonfiling chars (0–9)', subfields: '$a Uniform title, $l Language', example: '240 10 $a Five laws of library science. $l Hindi' },
  { tag: '245', block: '2XX', name: 'Title Statement (Title Proper & Responsibility)', repeatable: 'NR', indicators: 'Ind1: 0/1 (Title added entry) | Ind2: Nonfiling chars (0–9, e.g. "The "=4)', subfields: '$a Title proper, $b Remainder/Subtitle, $c Statement of responsibility', example: '245 14 $a The five laws of library science / $c S. R. Ranganathan.', examTip: 'Ind2 skips initial articles: "A "=2, "An "=3, "The "=4! Always tested in practical & NET exams.' },
  { tag: '246', block: '2XX', name: 'Varying Form of Title (Cover / Spine / Parallel Title)', repeatable: 'R', indicators: 'Ind1: Note/Entry control | Ind2: Type of title', subfields: '$a Title proper, $i Display text', example: '246 30 $a Five laws of library science' },
  { tag: '250', block: '2XX', name: 'Edition Statement', repeatable: 'R', indicators: 'Ind1: # | Ind2: #', subfields: '$a Edition statement, $b Remainder', example: '250 ## $a 23rd edition.' },
  { tag: '260', block: '2XX', name: 'Publication, Distribution, etc. (AACR2 Imprint)', repeatable: 'R', indicators: 'Ind1: # | Ind2: #', subfields: '$a Place, $b Publisher, $c Date', example: '260 ## $a Bangalore : $b Sarada Ranganathan Endowment, $c 2006.', examTip: 'Legacy AACR2 imprint field — replaced by Tag 264 in RDA!' },
  { tag: '264', block: '2XX', name: 'Production, Publication, Distribution, Manufacture & Copyright (RDA)', repeatable: 'R', indicators: 'Ind1: # | Ind2: 0 (Prod) / 1 (Pub) / 4 (Copyright)', subfields: '$a Place, $b Publisher name, $c Date', example: '264 #1 $a New Delhi : $b Ess Ess Publications, $c 2024.', examTip: 'RDA standard: Ind2 = 1 for Publication, Ind2 = 4 for Copyright date.' },

  // 3XX Physical Description & RDA Content/Media/Carrier
  { tag: '300', block: '3XX', name: 'Physical Description (Extent & Dimensions)', repeatable: 'R', indicators: 'Ind1: # | Ind2: #', subfields: '$a Extent (pages), $b Other physical details, $c Dimensions (cm)', example: '300 ## $a xxiv, 456 pages : $b illustrations ; $c 23 cm.' },
  { tag: '310', block: '3XX', name: 'Current Publication Frequency (Serials)', repeatable: 'NR', indicators: 'Ind1: # | Ind2: #', subfields: '$a Current frequency, $b Dates', example: '310 ## $a Quarterly' },
  { tag: '336', block: '3XX', name: 'Content Type (RDA — FRBR Expression)', repeatable: 'R', indicators: 'Ind1: # | Ind2: #', subfields: '$a Content type term, $b Code, $2 rdacontent', example: '336 ## $a text $b txt $2 rdacontent', examTip: 'RDA Trio: 336 Content (text), 337 Media (unmediated), 338 Carrier (volume) — replaced 245 $h GMD!' },
  { tag: '337', block: '3XX', name: 'Media Type (RDA — FRBR Manifestation)', repeatable: 'R', indicators: 'Ind1: # | Ind2: #', subfields: '$a Media type term, $b Code, $2 rdamedia', example: '337 ## $a unmediated $b n $2 rdamedia' },
  { tag: '338', block: '3XX', name: 'Carrier Type (RDA — FRBR Manifestation)', repeatable: 'R', indicators: 'Ind1: # | Ind2: #', subfields: '$a Carrier type term, $b Code, $2 rdacarrier', example: '338 ## $a volume $b nc $2 rdacarrier' },

  // 4XX Series
  { tag: '490', block: '4XX', name: 'Series Statement', repeatable: 'R', indicators: 'Ind1: 0 (Not traced) / 1 (Traced in 8XX) | Ind2: #', subfields: '$a Series statement, $v Volume/Sequential designation, $x ISSN', example: '490 1# $a Ranganathan series in library science ; $v 12' },

  // 5XX Notes
  { tag: '500', block: '5XX', name: 'General Note', repeatable: 'R', indicators: 'Ind1: # | Ind2: #', subfields: '$a General note', example: '500 ## $a Includes glossary and chronological index.' },
  { tag: '502', block: '5XX', name: 'Dissertation / Thesis Note', repeatable: 'R', indicators: 'Ind1: # | Ind2: #', subfields: '$b Degree (Ph.D.), $c Granting institution, $d Year', example: '502 ## $b Ph.D. $c University of Delhi $d 2023.' },
  { tag: '504', block: '5XX', name: 'Bibliography, etc. Note', repeatable: 'R', indicators: 'Ind1: # | Ind2: #', subfields: '$a Bibliography note', example: '504 ## $a Includes bibliographical references (pages 412-438) and index.' },
  { tag: '505', block: '5XX', name: 'Formatted Contents Note', repeatable: 'R', indicators: 'Ind1: 0 (Complete) / 1 (Incomplete) | Ind2: #/0', subfields: '$a Contents note, $t Title, $r Statement of responsibility', example: '505 0# $a Unit 1. Data & Information -- Unit 2. Knowledge Organization.' },
  { tag: '520', block: '5XX', name: 'Summary / Abstract Note', repeatable: 'R', indicators: 'Ind1: #/2/3 | Ind2: #', subfields: '$a Summary/Abstract text', example: '520 ## $a Comprehensive handbook on Colon Classification and facet analysis.' },
  { tag: '546', block: '5XX', name: 'Language Note', repeatable: 'R', indicators: 'Ind1: # | Ind2: #', subfields: '$a Language note, $b Script', example: '546 ## $a Text in English and Hindi (Devanagari script).' },

  // 6XX Subject Access
  { tag: '600', block: '6XX', name: 'Subject Added Entry — Personal Name', repeatable: 'R', indicators: 'Ind1: 1 | Ind2: 0 (LCSH) / 7 (Source in $2)', subfields: '$a Personal name, $d Dates, $x General subdivision', example: '600 10 $a Ranganathan, S. R., $d 1892-1972 $x Contributions in library science.' },
  { tag: '610', block: '6XX', name: 'Subject Added Entry — Corporate Name', repeatable: 'R', indicators: 'Ind1: 2 | Ind2: 0 (LCSH)', subfields: '$a Corporate name, $x General subdivision', example: '610 20 $a INFLIBNET Centre $x History.' },
  { tag: '650', block: '6XX', name: 'Subject Added Entry — Topical Term', repeatable: 'R', indicators: 'Ind1: # | Ind2: 0 (LCSH) / 2 (MeSH) / 7 (Other)', subfields: '$a Topical term, $x General, $z Geographic, $y Chronological, $v Form', example: '650 #0 $a Library science $z India $v Handbooks, manuals, etc.', examTip: 'Ind2 = 0 means LCSH, Ind2 = 2 means MeSH! Subfield $z = Geographic, $v = Form.' },
  { tag: '651', block: '6XX', name: 'Subject Added Entry — Geographic Name', repeatable: 'R', indicators: 'Ind1: # | Ind2: 0 (LCSH)', subfields: '$a Geographic name, $x General subdivision', example: '651 #0 $a India $x Libraries $x Legislation.' },
  { tag: '655', block: '6XX', name: 'Index Term — Genre / Form', repeatable: 'R', indicators: 'Ind1: # | Ind2: 7 (lcgft)', subfields: '$a Genre/Form term, $2 Source', example: '655 #7 $a Textbooks. $2 lcgft' },

  // 7XX Added Entries
  { tag: '700', block: '7XX', name: 'Added Entry — Personal Name (Co-author / Editor / Translator)', repeatable: 'R', indicators: 'Ind1: 1 (Surname) | Ind2: #', subfields: '$a Personal name, $e Relator term (editor, translator)', example: '700 1# $a Gopinath, M. A., $e editor.' },
  { tag: '710', block: '7XX', name: 'Added Entry — Corporate Name', repeatable: 'R', indicators: 'Ind1: 2 | Ind2: #', subfields: '$a Corporate name, $b Subordinate unit', example: '710 2# $a Documentation Research and Training Centre.' },
  { tag: '776', block: '7XX', name: 'Additional Physical Form Entry (Print ↔ eBook link)', repeatable: 'R', indicators: 'Ind1: 0 | Ind2: 8', subfields: '$i Display text, $t Title, $z ISBN, $x ISSN', example: '776 08 $i Online version: $t Five laws of library science $z 9788170009999' },

  // 8XX Series Added Entries & Electronic Location
  { tag: '830', block: '8XX', name: 'Series Added Entry — Uniform Title', repeatable: 'R', indicators: 'Ind1: # | Ind2: Nonfiling chars (0–9)', subfields: '$a Uniform title, $v Volume', example: '830 #0 $a Ranganathan series in library science ; $v 12.' },
  { tag: '852', block: '8XX', name: 'Location / Shelf Call Number (Holdings)', repeatable: 'R', indicators: 'Ind1: Shelving scheme | Ind2: #', subfields: '$a Institution, $b Sublocation, $h Classification part, $i Item part', example: '852 1# $a IITH $b Main Library $h 025.431 $i RAN' },
  { tag: '856', block: '8XX', name: 'Electronic Location and Access (URL / e-Resource)', repeatable: 'R', indicators: 'Ind1: 4 (HTTP/HTTPS) | Ind2: 0 (Resource) / 1 (Version)', subfields: '$u Uniform Resource Identifier (URL), $y Link text, $z Public note', example: '856 40 $u https://shodhganga.inflibnet.ac.in/ $y Full text via Shodhganga', examTip: 'Top UGC NET MCQ: Tag 856 with Ind1=4 stores HTTP/HTTPS URLs ($u)!' },
];

export const DDC_MAIN_AND_DIVISIONS: DdcClassEntry[] = [
  // 000 Computer Science, Information & General Works
  { code: '000', title: 'Computer science, knowledge & systems', parentMain: '000', note: 'Main Class 000: Computer Science, Information & General Works' },
  { code: '010', title: 'Bibliographies', parentMain: '000', note: 'National, subject & personal bibliographies' },
  { code: '020', title: 'Library & information sciences', parentMain: '000', note: 'Core LIS Main Division (020–029)', isLisHighlight: true },
  { code: '021', title: 'Library relationships (Networks, Cooperation, State & Libraries)', parentMain: '000', isLisHighlight: true },
  { code: '022', title: 'Administration of physical plant (Library Buildings)', parentMain: '000', isLisHighlight: true },
  { code: '023', title: 'Personnel management (Human Resources in Libraries)', parentMain: '000', isLisHighlight: true },
  { code: '025', title: 'Operations of libraries, archives, information centers', parentMain: '000', note: '025.1 Admin · 025.2 Acquisition · 025.3 Cataloguing · 025.4 Subject Analysis/Classification · 025.5 Reference · 025.6 Circulation · 025.8 Maintenance', isLisHighlight: true },
  { code: '025.3', title: 'Bibliographic analysis and control (Cataloguing)', parentMain: '000', note: '025.32 Descriptive cataloguing (AACR2/RDA) · 025.316 MARC', isLisHighlight: true },
  { code: '025.4', title: 'Subject analysis and control (Classification & Indexing)', parentMain: '000', note: '025.431 DDC · 025.432 UDC · 025.433 LCC · 025.435 Colon Classification · 025.49 Controlled Vocabularies', isLisHighlight: true },
  { code: '026', title: 'Libraries, archives & info centers devoted to specific subjects', parentMain: '000', isLisHighlight: true },
  { code: '027', title: 'General libraries (027.4 Public · 027.5 National/Govt · 027.7 Academic · 027.8 School)', parentMain: '000', isLisHighlight: true },
  { code: '028', title: 'Reading and use of other information media', parentMain: '000', isLisHighlight: true },
  { code: '030', title: 'Encyclopedias & books of facts', parentMain: '000' },
  { code: '050', title: 'Magazines, journals & serials', parentMain: '000' },
  { code: '060', title: 'Associations, organizations & museums', parentMain: '000' },
  { code: '070', title: 'News media, journalism & publishing', parentMain: '000' },
  { code: '080', title: 'Quotations & General collections', parentMain: '000' },
  { code: '090', title: 'Manuscripts & rare books', parentMain: '000' },

  // 100 Philosophy & Psychology
  { code: '100', title: 'Philosophy & Psychology (Main Class)', parentMain: '100' },
  { code: '110', title: 'Metaphysics', parentMain: '100' },
  { code: '120', title: 'Epistemology, causation & humankind', parentMain: '100' },
  { code: '130', title: 'Parapsychology & occultism', parentMain: '100' },
  { code: '140', title: 'Philosophical schools of thought', parentMain: '100' },
  { code: '150', title: 'Psychology', parentMain: '100' },
  { code: '160', title: 'Philosophical logic', parentMain: '100' },
  { code: '170', title: 'Ethics (Moral philosophy)', parentMain: '100' },
  { code: '180', title: 'Ancient, medieval & eastern philosophy (181.4 Indian Philosophy)', parentMain: '100' },
  { code: '190', title: 'Modern western philosophy', parentMain: '100' },

  // 200 Religion
  { code: '200', title: 'Religion (Main Class)', parentMain: '200' },
  { code: '210', title: 'Philosophy & theory of religion', parentMain: '200' },
  { code: '220', title: 'The Bible', parentMain: '200' },
  { code: '290', title: 'Other religions (294.3 Buddhism · 294.4 Jainism · 294.5 Hinduism · 294.6 Sikhism · 297 Islam)', parentMain: '200' },

  // 300 Social Sciences
  { code: '300', title: 'Social Sciences (Main Class)', parentMain: '300' },
  { code: '310', title: 'Statistics', parentMain: '300' },
  { code: '320', title: 'Political science', parentMain: '300' },
  { code: '330', title: 'Economics', parentMain: '300' },
  { code: '340', title: 'Law (346.0482 Copyright / IPR)', parentMain: '300' },
  { code: '350', title: 'Public administration & military science', parentMain: '300' },
  { code: '360', title: 'Social problems & social services', parentMain: '300' },
  { code: '370', title: 'Education (378 Higher Education)', parentMain: '300' },
  { code: '380', title: 'Commerce, communications & transportation', parentMain: '300' },
  { code: '390', title: 'Customs, etiquette & folklore', parentMain: '300' },

  // 400 Language
  { code: '400', title: 'Language (Main Class)', parentMain: '400' },
  { code: '410', title: 'Linguistics', parentMain: '400' },
  { code: '420', title: 'English & Old English languages', parentMain: '400' },
  { code: '490', title: 'Other languages (491.2 Sanskrit · 491.43 Hindi)', parentMain: '400' },

  // 500 Science
  { code: '500', title: 'Natural Sciences & Mathematics (Main Class)', parentMain: '500' },
  { code: '510', title: 'Mathematics', parentMain: '500' },
  { code: '520', title: 'Astronomy & allied sciences', parentMain: '500' },
  { code: '530', title: 'Physics', parentMain: '500' },
  { code: '540', title: 'Chemistry & allied sciences', parentMain: '500' },
  { code: '550', title: 'Earth sciences & geology', parentMain: '500' },
  { code: '560', title: 'Fossils & prehistoric life (Paleontology)', parentMain: '500' },
  { code: '570', title: 'Biology & life sciences', parentMain: '500' },
  { code: '580', title: 'Plants (Botany)', parentMain: '500' },
  { code: '590', title: 'Animals (Zoology)', parentMain: '500' },

  // 600 Technology
  { code: '600', title: 'Technology / Applied Sciences (Main Class)', parentMain: '600' },
  { code: '610', title: 'Medicine & health', parentMain: '600' },
  { code: '620', title: 'Engineering & allied operations', parentMain: '600' },
  { code: '630', title: 'Agriculture & related technologies', parentMain: '600' },
  { code: '640', title: 'Home & family management', parentMain: '600' },
  { code: '650', title: 'Management & auxiliary services (658 General Management)', parentMain: '600' },
  { code: '660', title: 'Chemical engineering', parentMain: '600' },
  { code: '670', title: 'Manufacturing', parentMain: '600' },
  { code: '680', title: 'Manufacture for specific uses (686 Printing & Bookbinding)', parentMain: '600' },
  { code: '690', title: 'Construction of buildings', parentMain: '600' },

  // 700 Arts & Recreation
  { code: '700', title: 'The Arts & Recreation (Main Class)', parentMain: '700' },
  { code: '720', title: 'Architecture', parentMain: '700' },
  { code: '740', title: 'Graphic arts & decorative arts', parentMain: '700' },
  { code: '770', title: 'Photography, computer art & film', parentMain: '700' },
  { code: '780', title: 'Music', parentMain: '700' },
  { code: '790', title: 'Sports, games & entertainment', parentMain: '700' },

  // 800 Literature
  { code: '800', title: 'Literature & Rhetoric (Main Class)', parentMain: '800' },
  { code: '810', title: 'American literature in English', parentMain: '800' },
  { code: '820', title: 'English & Old English literatures', parentMain: '800' },
  { code: '890', title: 'Other literatures (891.2 Sanskrit · 891.43 Hindi)', parentMain: '800' },

  // 900 History & Geography
  { code: '900', title: 'History & Geography (Main Class)', parentMain: '900' },
  { code: '910', title: 'Geography & travel (915.4 Geography of India)', parentMain: '900' },
  { code: '920', title: 'Biography, genealogy & insignia', parentMain: '900' },
  { code: '930', title: 'History of ancient world (to ca. 499)', parentMain: '900' },
  { code: '940', title: 'History of Europe', parentMain: '900' },
  { code: '950', title: 'History of Asia (954 History of India)', parentMain: '900' },
  { code: '960', title: 'History of Africa', parentMain: '900' },
  { code: '970', title: 'History of North America', parentMain: '900' },
  { code: '980', title: 'History of South America', parentMain: '900' },
  { code: '990', title: 'History of other areas', parentMain: '900' },
];

export const DDC_AUXILIARY_TABLES: DdcTableEntry[] = [
  { table: 'Table 1', name: 'Standard Subdivisions', scope: 'Form, methodology, periodicals, dictionaries, education, history — attachable to any base number unless instructed otherwise.', examples: '-03 Dictionaries/Encyclopedias · -05 Serials · -07 Education/Research · -09 Historical/Geographic treatment' },
  { table: 'Table 2', name: 'Geographic Areas, Historical Periods, Biography', scope: 'Used directly where instructed or via T1 -09.', examples: '-54 India (-5456 Delhi, -5482 Tamil Nadu, -5484 Telangana/AP) · -41 UK · -73 USA' },
  { table: 'Table 3', name: 'Subdivisions for the Arts, Individual Literatures & Specific Literary Forms', scope: 'Sub-tables T3A (Single author), T3B (Two or more authors), T3C (Additional elements).', examples: '-1 Poetry · -2 Drama · -3 Fiction · -4 Essays' },
  { table: 'Table 4', name: 'Subdivisions of Individual Languages & Language Families', scope: 'Used ONLY with Main Class 400 (Language).', examples: '-3 Dictionaries · -5 Grammar · -8 Standard usage' },
  { table: 'Table 5', name: 'Ethnic and National Groups', scope: 'Used via T1 -089 or direct schedule instructions (formerly Racial, Ethnic, National Groups).', examples: '-91411 Indians · -21 English' },
  { table: 'Table 6', name: 'Languages', scope: 'Used for bilingual dictionaries, translations, and subject works in specific languages.', examples: '-21 English · -91431 Hindi · -912 Sanskrit' },
];

export const COLON_PMEST_FACETS: ColonFacetEntry[] = [
  { facet: 'Personality [P]', symbol: ',', symbolName: 'Comma', meaning: 'Core entity / primary focus (identified via Principle of Residue).', example: '2,3 Academic Libraries · 2,4 University Libraries' },
  { facet: 'Matter [M]', symbol: ';', symbolName: 'Semicolon', meaning: 'Material, property, or method (e.g., reading materials in LIS).', example: '2;46 Periodicals · 2;14 Printed Books' },
  { facet: 'Energy [E]', symbol: ':', symbolName: 'Colon', meaning: 'Action, process, problem, or operation performed.', example: '2:51 Classification · 2:55 Cataloguing · 2:7 Reference Service' },
  { facet: 'Space [S]', symbol: '.', symbolName: 'Dot', meaning: 'Geographical area or locale (44 = India).', example: '.44 India · .4411 Tamil Nadu · .56 Great Britain' },
  { facet: 'Time [T]', symbol: "'", symbolName: 'Single Inverted Comma', meaning: 'Chronological period (N = 1900–1999, P = 2000–2099).', example: "'N48 = 1948 · 'P26 = 2026 (2:51N3 = Colon Classification)" },
];
