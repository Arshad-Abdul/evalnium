export type ChronoCategory =
  | 'acts'
  | 'ranganathan'
  | 'classification'
  | 'cataloguing'
  | 'associations'
  | 'software_ict';

export interface ChronoMilestone {
  id: string;
  year: number;
  yearLabel?: string;
  title: string;
  category: ChronoCategory;
  region: 'India' | 'Global';
  keyFigure?: string;
  examNote: string;
  relatedTopic?: string;
}

export interface IndianLibraryAct {
  state: string;
  year: number;
  actName: string;
  hasCess: boolean;
  cessDetail: string;
  examHighlight: string;
}

export const CHRONO_CATEGORY_META: Record<ChronoCategory, { label: string; shortLabel: string; practiceTopic: string }> = {
  acts: { label: 'Indian Library Acts', shortLabel: 'Library Acts', practiceTopic: 'Library Legislation' },
  ranganathan: { label: 'Ranganathan & Indian LIS', shortLabel: 'Indian LIS', practiceTopic: 'S.R. Ranganathan' },
  classification: { label: 'Classification Schemes', shortLabel: 'Classification', practiceTopic: 'Colon Classification' },
  cataloguing: { label: 'Cataloguing & Metadata', shortLabel: 'Cataloguing', practiceTopic: 'MARC 21' },
  associations: { label: 'Associations & Networks', shortLabel: 'Associations', practiceTopic: 'Library Associations' },
  software_ict: { label: 'ILS, Digital Libraries & Metrics', shortLabel: 'Automation & ICT', practiceTopic: 'Library Automation' },
};

export const INDIAN_LIBRARY_ACTS: IndianLibraryAct[] = [
  { state: 'Tamil Nadu (Madras)', year: 1948, actName: 'Madras Public Libraries Act, 1948', hasCess: true, cessDetail: '5% (revised to 10%) surcharge on property/house tax', examHighlight: 'First Public Library Act in Independent India; drafted with S.R. Ranganathan.' },
  { state: 'Andhra Pradesh', year: 1960, actName: 'Andhra Pradesh Public Libraries Act, 1960', hasCess: true, cessDetail: '8 paise per rupee surcharge on property/house tax', examHighlight: 'Unified Hyderabad Act (1955) & Madras Act areas; separate Directorate of Public Libraries.' },
  { state: 'Karnataka (Mysore)', year: 1965, actName: 'Karnataka Public Libraries Act, 1965', hasCess: true, cessDetail: '3% (revised to 6%) cess on land revenue, property, octroi & vehicle tax', examHighlight: 'Widest cess base in India; State Library Service employees are govt servants.' },
  { state: 'Maharashtra', year: 1967, actName: 'Maharashtra Public Libraries Act, 1967', hasCess: false, cessDetail: 'No Library Cess (funded by State Govt grant ≥ ₹25 lakh)', examHighlight: 'First Indian State Library Act WITHOUT a Library Cess.' },
  { state: 'West Bengal', year: 1979, actName: 'West Bengal Public Libraries Act, 1979', hasCess: false, cessDetail: 'No Library Cess (State Consolidated Fund)', examHighlight: 'Enacted after 1979; Local Library Authorities at district level.' },
  { state: 'Manipur', year: 1988, actName: 'Manipur Public Libraries Act, 1988', hasCess: false, cessDetail: 'No Library Cess', examHighlight: 'First North-Eastern state to enact a Public Libraries Act.' },
  { state: 'Kerala', year: 1989, actName: 'Kerala Public Libraries (Kerala Granthasala Sangham) Act, 1989', hasCess: true, cessDetail: '5% surcharge on building/property tax', examHighlight: 'Democratic elected Kerala State Library Council; built on P.N. Panicker movement.' },
  { state: 'Haryana', year: 1989, actName: 'Haryana Public Libraries Act, 1989', hasCess: true, cessDetail: 'Provision for local body surcharge on house/property tax', examHighlight: 'Enacted same year as Kerala (1989); State Library Authority headed by Minister.' },
  { state: 'Mizoram', year: 1993, actName: 'Mizoram Public Libraries Act, 1993', hasCess: false, cessDetail: 'No Library Cess', examHighlight: 'Second North-Eastern state; State Library Council with 5-tier system.' },
  { state: 'Goa', year: 1993, actName: 'Goa Public Libraries Act, 1993', hasCess: true, cessDetail: 'Surcharge on IMFL / excise duty (unique cess source!)', examHighlight: 'Famous UGC NET MCQ: Goa levies library cess on liquor/excise duty.' },
  { state: 'Gujarat', year: 2001, actName: 'Gujarat Public Libraries Act, 2001', hasCess: false, cessDetail: 'No Library Cess', examHighlight: 'Provides for State Library Development Council and Public Library Fund.' },
  { state: 'Odisha (Orissa)', year: 2001, actName: 'Orissa Public Libraries Act, 2001', hasCess: false, cessDetail: 'No Library Cess (passed 2001, assented 2002)', examHighlight: 'Establishes Gandhi Pathagar / public library network funded by state grants.' },
  { state: 'Uttarakhand', year: 2005, actName: 'Uttaranchal Public Libraries Act, 2005', hasCess: false, cessDetail: 'No Library Cess', examHighlight: 'Passed in 2005; renamed Uttarakhand Public Libraries Act.' },
  { state: 'Rajasthan', year: 2006, actName: 'Rajasthan Public Libraries Act, 2006', hasCess: false, cessDetail: 'No Library Cess', examHighlight: 'Frequently asked in RSMSSB Librarian & UGC NET exams.' },
  { state: 'Uttar Pradesh', year: 2006, actName: 'Uttar Pradesh Public Libraries Act, 2006', hasCess: false, cessDetail: 'No Library Cess', examHighlight: 'Enacted in September 2006; State Library Council chaired by Minister.' },
  { state: 'Lakshadweep', year: 2007, actName: 'Lakshadweep Public Libraries Act, 2007', hasCess: false, cessDetail: 'No Library Cess', examHighlight: 'First Union Territory legislation in the standard 19-Acts chronology.' },
  { state: 'Bihar', year: 2008, actName: 'Bihar State Public Library and Information Centre Act, 2008', hasCess: false, cessDetail: 'No Library Cess', examHighlight: 'Creates Bihar State Library & Information Centre Authority.' },
  { state: 'Chhattisgarh', year: 2008, actName: 'Chhattisgarh Public Libraries Act, 2008', hasCess: false, cessDetail: 'No Library Cess', examHighlight: 'Enacted in 2008 (implemented 2009); establishes State Library Council.' },
  { state: 'Arunachal Pradesh', year: 2009, actName: 'Arunachal Pradesh Public Libraries Act, 2009', hasCess: false, cessDetail: 'No Library Cess', examHighlight: '19th Indian State/UT Public Library Act; frequently asked as the latest in NET PYQs.' },
];

export const LIS_CHRONO_MILESTONES: ChronoMilestone[] = [
  // --- Library Acts (Key Milestones) ---
  { id: 'act_uk_1850', year: 1850, title: 'Public Libraries Act (United Kingdom)', category: 'acts', region: 'Global', keyFigure: 'Edward Edwards & William Ewart', examNote: 'World’s first modern national Public Libraries Act (14 August 1850).' },
  { id: 'act_kolhapur_1945', year: 1945, title: 'Kolhapur Public Libraries Act (Princely State)', category: 'acts', region: 'India', examNote: 'First public library legislation in pre-Independence India (Princely State of Kolhapur).' },
  { id: 'act_madras_1948', year: 1948, title: 'Madras (Tamil Nadu) Public Libraries Act', category: 'acts', region: 'India', keyFigure: 'S. R. Ranganathan', examNote: 'First Public Library Act in Independent India; levies library cess on property tax.' },
  { id: 'act_dba_1954', year: 1954, title: 'Delivery of Books (Public Libraries) Act, India', category: 'acts', region: 'India', examNote: 'Amended in 1956 to include Newspapers; publishers must send 1 copy within 30 days to 4 depository libraries (Kolkata, Mumbai, Chennai, Delhi).' },
  { id: 'act_ap_1960', year: 1960, title: 'Andhra Pradesh Public Libraries Act', category: 'acts', region: 'India', examNote: '2nd state act in Independent India; levies 8% property tax library cess.' },
  { id: 'act_kar_1965', year: 1965, title: 'Karnataka (Mysore) Public Libraries Act', category: 'acts', region: 'India', keyFigure: 'S. R. Ranganathan Committee', examNote: '3rd state act; widest cess provision (land revenue, property, vehicle tax).' },
  { id: 'act_mah_1967', year: 1967, title: 'Maharashtra Public Libraries Act', category: 'acts', region: 'India', examNote: '4th state act and the FIRST Indian Library Act without a Library Cess.' },
  { id: 'act_wb_1979', year: 1979, title: 'West Bengal Public Libraries Act', category: 'acts', region: 'India', examNote: '5th state act; no library cess.' },
  { id: 'act_manipur_1988', year: 1988, title: 'Manipur Public Libraries Act', category: 'acts', region: 'India', examNote: '6th state act; first North-Eastern state library act.' },
  { id: 'act_kerala_1989', year: 1989, title: 'Kerala & Haryana Public Libraries Acts', category: 'acts', region: 'India', examNote: 'Both Kerala (with 5% cess) and Haryana passed their acts in 1989.' },
  { id: 'act_goa_1993', year: 1993, title: 'Goa & Mizoram Public Libraries Acts', category: 'acts', region: 'India', examNote: 'Goa uniquely collects library cess via surcharge on excise/liquor; Mizoram has no cess.' },
  { id: 'act_guj_2001', year: 2001, title: 'Gujarat & Odisha Public Libraries Acts', category: 'acts', region: 'India', examNote: 'Both enacted in 2001 without library cess.' },
  { id: 'act_ukd_2005', year: 2005, title: 'Uttarakhand Public Libraries Act', category: 'acts', region: 'India', examNote: 'Enacted in 2005; no library cess.' },
  { id: 'act_raj_up_2006', year: 2006, title: 'Rajasthan & Uttar Pradesh Public Libraries Acts', category: 'acts', region: 'India', examNote: 'Both enacted in 2006 without library cess.' },
  { id: 'act_bih_cg_2008', year: 2008, title: 'Bihar & Chhattisgarh Public Libraries Acts', category: 'acts', region: 'India', examNote: 'Enacted in 2008; Lakshadweep preceded in 2007.' },
  { id: 'act_ap_2009', year: 2009, title: 'Arunachal Pradesh Public Libraries Act', category: 'acts', region: 'India', examNote: '19th Public Libraries Act in India; no library cess.' },

  // --- S.R. Ranganathan & Indian LIS ---
  { id: 'ind_calcutta_1836', year: 1836, title: 'Calcutta Public Library Opened', category: 'ranganathan', region: 'India', examNote: 'Opened 21 March 1836; later merged with Imperial Library (1903) to become National Library of India.' },
  { id: 'ind_ranganathan_1892', year: 1892, title: 'Birth of Dr. S. R. Ranganathan (9/12 Aug 1892)', category: 'ranganathan', region: 'India', keyFigure: 'Shiyali Ramamrita Ranganathan', examNote: '12 August is celebrated as National Librarians’ Day in India.' },
  { id: 'ind_imperial_1903', year: 1903, title: 'Imperial Library Opened to Public (Calcutta)', category: 'ranganathan', region: 'India', keyFigure: 'Lord Curzon & John Macfarlane', examNote: 'Opened 30 Jan 1903 at Metcalfe Hall; John Macfarlane was its first Librarian.' },
  { id: 'ind_baroda_1910', year: 1910, title: 'Baroda Public Library Movement & Borden School (1911)', category: 'ranganathan', region: 'India', keyFigure: 'Sayajirao Gaekwad III & W.A. Borden', examNote: 'W.A. Borden started India’s first library training class in Baroda (1911); Asa Don Dickinson started Punjab Univ. course (1915).' },
  { id: 'ind_madras_lib_1924', year: 1924, title: 'Ranganathan Appointed First Librarian of Madras University', category: 'ranganathan', region: 'India', keyFigure: 'S. R. Ranganathan', examNote: 'Trained under W.C. Berwick Sayers at University College London (1924–25).' },
  { id: 'ind_5laws_1928', year: 1928, title: 'Five Laws of Library Science Enunciated', category: 'ranganathan', region: 'India', keyFigure: 'S. R. Ranganathan', examNote: 'Formulated in 1928 at Meenakshi College, Annamalainagar; Madras Library Association (MALA) also founded 1928.' },
  { id: 'ind_5laws_book_1931', year: 1931, title: 'The Five Laws of Library Science Published', category: 'ranganathan', region: 'India', keyFigure: 'S. R. Ranganathan', examNote: 'First edition published by MALA in 1931; Foreword by Sir P.S. Sivaswami Aiyer, Intro by W.C. Berwick Sayers.' },
  { id: 'ind_prolegomena_1937', year: 1937, title: 'Prolegomena to Library Classification (1st Ed.)', category: 'ranganathan', region: 'India', keyFigure: 'S. R. Ranganathan', examNote: '2nd Ed. (1957), 3rd Ed. (1967) — foundational treatise on Canons & Principles of Classification.' },
  { id: 'ind_natlib_1948', year: 1948, title: 'National Library of India Act (Imperial Library Renamed)', category: 'ranganathan', region: 'India', keyFigure: 'B. S. Kesavan (1st Librarian)', examNote: 'Shifted to Belvedere Estate, Kolkata; opened to public by Maulana Abul Kalam Azad on 1 Feb 1953.' },
  { id: 'ind_dpl_1951', year: 1951, title: 'Delhi Public Library (DPL) Established with UNESCO', category: 'ranganathan', region: 'India', keyFigure: 'Jawaharlal Nehru (Inaugurated 27 Oct 1951)', examNote: 'Pilot public library project of UNESCO & Govt of India; 4th Depository Library (1981).' },
  { id: 'ind_insdoc_1952', year: 1952, title: 'INSDOC Established under CSIR', category: 'ranganathan', region: 'India', examNote: 'Merged with NISCOM in 2002 to form NISCAIR, and in 2021 merged into CSIR-NIScPR.' },
  { id: 'ind_sinha_1957', year: 1957, title: 'Advisory Committee for Libraries (K. P. Sinha Committee)', category: 'ranganathan', region: 'India', keyFigure: 'K. P. Sinha', examNote: 'Report submitted 1958/59; Ranganathan also received Padma Shri in 1957 & UGC Library Committee appointed.' },
  { id: 'ind_drtc_1962', year: 1962, title: 'DRTC (Documentation Research & Training Centre) Founded', category: 'ranganathan', region: 'India', keyFigure: 'S. R. Ranganathan & P. C. Mahalanobis', examNote: 'Established in Bangalore under Indian Statistical Institute (ISI).' },
  { id: 'ind_rrrlf_1972', year: 1972, title: 'Raja Rammohun Roy Library Foundation (RRRLF)', category: 'ranganathan', region: 'India', examNote: 'Established 22 May 1972 in Kolkata (Ministry of Culture) to promote public libraries across India.' },
  { id: 'ind_nkc_2005', year: 2005, title: 'National Knowledge Commission (NKC) Working Group on Libraries', category: 'ranganathan', region: 'India', keyFigure: 'Sam Pitroda (Chair)', examNote: 'Recommended National Mission on Libraries (NML launched 2012/2014).' },

  // --- Classification Schemes ---
  { id: 'cls_ddc_1876', year: 1876, title: 'Dewey Decimal Classification (DDC) 1st Edition', category: 'classification', region: 'Global', keyFigure: 'Melvil Dewey', examNote: '44-page pamphlet titled "A Classification and Subject Index..." published anonymously in 1876.' },
  { id: 'cls_ec_1891', year: 1891, title: 'Expansive Classification (EC)', category: 'classification', region: 'Global', keyFigure: 'Charles Ammi Cutter', examNote: '7 progressive schedules; influenced Library of Congress Classification.' },
  { id: 'cls_lcc_1904', year: 1904, title: 'Library of Congress Classification (LCC)', category: 'classification', region: 'Global', keyFigure: 'Herbert Putnam & Charles Martel', examNote: 'Enumerative scheme using 21 single letters (excluding I, O, W, X, Y) for main classes.' },
  { id: 'cls_udc_1905', year: 1905, title: 'Universal Decimal Classification (UDC) 1st Edition', category: 'classification', region: 'Global', keyFigure: 'Paul Otlet & Henri La Fontaine', examNote: 'First French edition "Manuel du Répertoire Bibliographique Universel" (1905); first almost-faceted scheme.' },
  { id: 'cls_sc_1906', year: 1906, title: 'Subject Classification (SC)', category: 'classification', region: 'Global', keyFigure: 'James Duff Brown', examNote: 'One-place theory based on Matter, Life, Mind, Record; Categorical Table.' },
  { id: 'cls_cc1_1933', year: 1933, title: 'Colon Classification (CC) 1st Edition', category: 'classification', region: 'India', keyFigure: 'S. R. Ranganathan', examNote: 'First Analytico-Synthetic classification; Editions: 1st (1933), 2nd (1939), 3rd (1950), 4th (1952 — PMEST introduced), 5th (1957), 6th (1960/63R), 7th (1987).' },
  { id: 'cls_bc_1935', year: 1935, title: 'Bibliographic Classification (BC1) by H. E. Bliss', category: 'classification', region: 'Global', keyFigure: 'Henry Evelyn Bliss', examNote: 'Based on Educational & Scientific Consensus; BC2 revised by J. Mills starting 1977.' },
  { id: 'cls_cc4_1952', year: 1952, title: 'Colon Classification 4th Edition — PMEST Indicators Introduced', category: 'classification', region: 'India', keyFigure: 'S. R. Ranganathan', examNote: 'Replaced single colon ":" for all facets with separate connecting symbols ( , ; : . \' ).' },
  { id: 'cls_ric_1961', year: 1961, title: 'Rider’s International Classification (RIC)', category: 'classification', region: 'Global', keyFigure: 'Fremont Rider', examNote: 'Pure 3-letter notation, purely enumerative scheme with no auxiliary tables.' },
  { id: 'cls_bso_1978', year: 1978, title: 'Broad System of Ordering (BSO)', category: 'classification', region: 'Global', keyFigure: 'UNESCO & FID (Eric Coates)', examNote: 'Switching language for UNISIST information exchange.' },
  { id: 'cls_cc7_1987', year: 1987, title: 'Colon Classification 7th Edition', category: 'classification', region: 'India', keyFigure: 'Edited by M. A. Gopinath', examNote: 'Freely faceted analytico-synthetic classification with Speciators & Basic Subjects.' },
  { id: 'cls_ddc23_2011', year: 2011, title: 'DDC 23rd Edition Published (Last Print Edition)', category: 'classification', region: 'Global', keyFigure: 'OCLC / Joan S. Mitchell', examNote: '4 volumes, 6 Auxiliary Tables (Table 7 was discontinued in DDC 22 in 2003); now continuously updated via WebDewey.' },

  // --- Cataloguing & Metadata ---
  { id: 'cat_panizzi_1841', year: 1841, title: 'British Museum 91 Cataloguing Rules', category: 'cataloguing', region: 'Global', keyFigure: 'Sir Anthony Panizzi', examNote: 'First major modern cataloguing code (91 rules).' },
  { id: 'cat_cutter_1876', year: 1876, title: 'Rules for a Dictionary Catalog', category: 'cataloguing', region: 'Global', keyFigure: 'Charles Ammi Cutter', examNote: 'Defined the classic 3 Objects of a Library Catalogue (Finding, Collocating, Choice).' },
  { id: 'cat_ala_1908', year: 1908, title: 'Anglo-American Code (AA Code 1908)', category: 'cataloguing', region: 'Global', keyFigure: 'ALA & LA (UK)', examNote: 'First international cooperative cataloguing code.' },
  { id: 'cat_ccc_1934', year: 1934, title: 'Classified Catalogue Code (CCC) 1st Edition', category: 'cataloguing', region: 'India', keyFigure: 'S. R. Ranganathan', examNote: 'First code for a Classified Catalogue; 5th Ed. (1964) with Chain Procedure.' },
  { id: 'cat_paris_1961', year: 1961, title: 'Paris Principles (ICCP)', category: 'cataloguing', region: 'Global', keyFigure: 'IFLA', examNote: 'International Conference on Cataloguing Principles — foundation for AACR1 & AACR2.' },
  { id: 'cat_marc_1966', year: 1966, title: 'MARC Pilot Project (Library of Congress)', category: 'cataloguing', region: 'Global', keyFigure: 'Henriette Avram', examNote: 'Machine-Readable Cataloging launched 1966; MARC II in 1968; ISO 2709 record structure.' },
  { id: 'cat_aacr1_1967', year: 1967, title: 'AACR1 (Anglo-American Cataloguing Rules)', category: 'cataloguing', region: 'Global', examNote: 'Published in separate North American and British texts.' },
  { id: 'cat_isbd_1971', year: 1971, title: 'ISBD(M) — International Standard Bibliographic Description', category: 'cataloguing', region: 'Global', keyFigure: 'IFLA', examNote: 'Standardized 8 descriptive areas & punctuation; ISBD(G) in 1977; Consolidated ISBD in 2011.' },
  { id: 'cat_unimarc_1977', year: 1977, title: 'UNIMARC Developed by IFLA', category: 'cataloguing', region: 'Global', keyFigure: 'IFLA', examNote: 'Created as a universal exchange format between national MARC formats.' },
  { id: 'cat_aacr2_1978', year: 1978, title: 'AACR2 Published (Revised 1988 & 2002)', category: 'cataloguing', region: 'Global', keyFigure: 'Michael Gorman & Paul Winkler', examNote: 'Unified British & North American text; Part I Description (based on ISBD), Part II Headings.' },
  { id: 'cat_dc_1995', year: 1995, title: 'Dublin Core Metadata Element Set (15 Core Elements)', category: 'cataloguing', region: 'Global', keyFigure: 'OCLC / NCSA (Dublin, Ohio)', examNote: '15 core elements (ISO 15836); cornerstone of digital repository metadata (DSpace/OAI-PMH).' },
  { id: 'cat_frbr_1998', year: 1998, title: 'FRBR (Functional Requirements for Bibliographic Records)', category: 'cataloguing', region: 'Global', keyFigure: 'IFLA', examNote: 'Group 1 Entities: WEMI (Work, Expression, Manifestation, Item); followed by FRAD (2009) & FRSAD (2010).' },
  { id: 'cat_marc21_1999', year: 1999, title: 'MARC 21 Harmonization (USMARC + CAN/MARC)', category: 'cataloguing', region: 'Global', keyFigure: 'Library of Congress & NLC', examNote: '5 formats: Bibliographic, Authority, Holdings, Classification, Community Information.' },
  { id: 'cat_rda_2010', year: 2010, title: 'RDA (Resource Description and Access) Released', category: 'cataloguing', region: 'Global', keyFigure: 'JSC / RSC (ALA, CILIP, CFLA)', examNote: 'Successor to AACR2 built on FRBR/LRM; introduced MARC tags 336 (Content), 337 (Media), 338 (Carrier).' },
  { id: 'cat_bibframe_2012', year: 2012, title: 'BIBFRAME (Bibliographic Framework) Initiative', category: 'cataloguing', region: 'Global', keyFigure: 'Library of Congress', examNote: 'Linked Data (RDF) successor to MARC 21; BIBFRAME 2.0 (2016) uses Work, Instance, Item.' },
  { id: 'cat_lrm_2017', year: 2017, title: 'IFLA LRM (Library Reference Model)', category: 'cataloguing', region: 'Global', keyFigure: 'IFLA', examNote: 'Consolidated FRBR, FRAD, and FRSAD into one unified conceptual model.' },

  // --- Associations & Networks ---
  { id: 'assoc_ala_1876', year: 1876, title: 'ALA (American Library Association) Founded', category: 'associations', region: 'Global', keyFigure: 'Melvil Dewey (Philadelphia, 6 Oct 1876)', examNote: 'World’s oldest and largest library association; HQ: Chicago.' },
  { id: 'assoc_la_1877', year: 1877, title: 'Library Association (UK) Founded → CILIP (2002)', category: 'associations', region: 'Global', examNote: 'Merged with IIS in 2002 to form CILIP (Chartered Institute of Library and Information Professionals), HQ: London.' },
  { id: 'assoc_fid_1895', year: 1895, title: 'IIB Founded (Renamed FID in 1937)', category: 'associations', region: 'Global', keyFigure: 'Paul Otlet & Henri La Fontaine', examNote: 'International Federation for Information and Documentation; dissolved in 2002.' },
  { id: 'assoc_sla_1909', year: 1909, title: 'SLA (Special Libraries Association) Founded', category: 'associations', region: 'Global', keyFigure: 'John Cotton Dana', examNote: 'Founded at Bretton Woods, New Hampshire; motto: "Putting Knowledge to Work".' },
  { id: 'assoc_aslib_1924', year: 1924, title: 'ASLIB Founded (UK)', category: 'associations', region: 'Global', examNote: 'Association for Information Management; HQ: London.' },
  { id: 'assoc_ifla_1927', year: 1927, title: 'IFLA Founded (Edinburgh, 30 Sept 1927)', category: 'associations', region: 'Global', keyFigure: 'Isak Collijn (1st President)', examNote: 'Headquarters: The Hague, Netherlands; global voice of libraries.' },
  { id: 'assoc_ila_1933', year: 1933, title: 'ILA (Indian Library Association) Founded', category: 'associations', region: 'India', keyFigure: 'M. O. Thomas (1st President) & K. M. Asadullah', examNote: 'Founded 13 Sept 1933 in Calcutta; HQ: Mukherjee Nagar, Delhi; publishes JILA.' },
  { id: 'assoc_unesco_1945', year: 1945, title: 'UNESCO Founded (Paris HQ)', category: 'associations', region: 'Global', examNote: 'UNESCO Public Library Manifesto: 1949 → 1972 → 1994 → 2022 (IFLA-UNESCO).' },
  { id: 'assoc_iaslic_1955', year: 1955, title: 'IASLIC Founded (Kolkata, 3 Sept 1955)', category: 'associations', region: 'India', keyFigure: 'Dr. S. L. Hora (1st President)', examNote: 'Indian Association of Special Libraries and Information Centres; publishes IASLIC Bulletin & ILSA.' },
  { id: 'assoc_oclc_1967', year: 1967, title: 'OCLC Founded (Ohio College Library Center)', category: 'associations', region: 'Global', keyFigure: 'Fred Kilgour', examNote: 'Runs WorldCat, WebDewey, and EZproxy; HQ: Dublin, Ohio.' },
  { id: 'assoc_iatlis_1969', year: 1969, title: 'IATLIS Founded (19 Dec 1969)', category: 'associations', region: 'India', examNote: 'Indian Association of Teachers of Library and Information Science; HQ: Patiala.' },
  { id: 'assoc_delnet_1988', year: 1988, title: 'DELNET Started (Registered as Society 1992)', category: 'associations', region: 'India', keyFigure: 'H. K. Kaul', examNote: 'Developing Library Network (formerly Delhi Library Network); HQ: JNU Campus, New Delhi.' },
  { id: 'assoc_inflibnet_1991', year: 1991, title: 'INFLIBNET Centre Initiated by UGC', category: 'associations', region: 'India', examNote: 'Became autonomous Inter-University Centre in 1996; HQ: Gandhinagar, Gujarat; runs SOUL, Shodhganga, VIDWAN, IRINS.' },
  { id: 'assoc_shodhganga_2011', year: 2011, title: 'Shodhganga & e-ShodhSindhu (2015) / NDLI (2016)', category: 'associations', region: 'India', examNote: 'Shodhganga (ETDs by INFLIBNET); e-ShodhSindhu (2015 merged UGC-INFONET, INDEST-AICTE, N-LIST); NDLI (IIT Kharagpur).' },
  { id: 'assoc_onos_2024', year: 2024, title: 'One Nation One Subscription (ONOS) Approved by Union Cabinet', category: 'associations', region: 'India', examNote: 'Approved Nov 2024, effective 1 Jan 2025 via INFLIBNET — nationwide access to 13,000+ scholarly journals.' },

  // --- Automation, Digital Libraries & Bibliometrics ---
  { id: 'ict_lotka_1926', year: 1926, title: 'Lotka’s Law of Author Productivity', category: 'software_ict', region: 'Global', keyFigure: 'Alfred J. Lotka', examNote: 'Inverse square law of scientific productivity (1/n²).' },
  { id: 'ict_bradford_1934', year: 1934, title: 'Bradford’s Law of Scattering', category: 'software_ict', region: 'Global', keyFigure: 'S. C. Bradford', examNote: 'Core journals vs. zones in ratio 1 : n : n².' },
  { id: 'ict_zipf_1935', year: 1935, title: 'Zipf’s Law of Word Frequency', category: 'software_ict', region: 'Global', keyFigure: 'George Kingsley Zipf', examNote: 'Rank × Frequency ≈ Constant (Principle of Least Effort, 1949).' },
  { id: 'ict_sci_1964', year: 1964, title: 'Science Citation Index (SCI) Launched', category: 'software_ict', region: 'Global', keyFigure: 'Eugene Garfield (ISI)', examNote: 'Foundation of Impact Factor & Web of Science; Alan Pritchard coined "Bibliometrics" in 1969.' },
  { id: 'ict_cdsisis_1985', year: 1985, title: 'CDS/ISIS (Micro-ISIS) Released by UNESCO', category: 'software_ict', region: 'Global', examNote: 'Free bibliographic DBMS widely used in Indian libraries before Koha/SOUL; WinISIS followed.' },
  { id: 'ict_greenstone_1997', year: 1997, title: 'Greenstone Digital Library Software (GSDL)', category: 'software_ict', region: 'Global', keyFigure: 'Ian Witten (Univ. of Waikato, NZ)', examNote: 'Open-source digital library suite supported by UNESCO & Human Info NGO.' },
  { id: 'ict_koha_2000', year: 2000, title: 'Koha — World’s First Open-Source ILS Released', category: 'software_ict', region: 'Global', keyFigure: 'Katipo Communications (Horowhenua Library Trust, NZ)', examNote: 'Developed late 1999, live Jan 2000; Perl + MySQL/MariaDB + Zebra/Elasticsearch; GPL license.' },
  { id: 'ict_soul_2000', year: 2000, title: 'SOUL 1.0 Released by INFLIBNET', category: 'software_ict', region: 'India', keyFigure: 'INFLIBNET Centre', examNote: 'Software for University Libraries: SOUL 1.0 (2000), SOUL 2.0 (2009), SOUL 3.0 (2021).' },
  { id: 'ict_dspace_2002', year: 2002, title: 'DSpace Open-Source Institutional Repository Released', category: 'software_ict', region: 'Global', keyFigure: 'MIT Libraries & HP Labs', examNote: 'Written in Java (PostgreSQL + Solr); powers Shodhganga and most Indian institutional repositories.' },
  { id: 'ict_scopus_2004', year: 2004, title: 'Scopus (Elsevier) & Google Scholar Launched', category: 'software_ict', region: 'Global', examNote: 'Launched Nov 2004; h-index introduced by Jorge E. Hirsch in 2005.' },
  { id: 'ict_orcid_2012', year: 2012, title: 'ORCID Registry Launched (16-Digit Author ID)', category: 'software_ict', region: 'Global', examNote: 'ISO 27729 persistent digital identifier for researchers.' },
];
