// 측정 항목, 카테고리, 브랜드 정의

// unit이 없으면 cm
export const MEASURES = {
  length:     { label: '총장',         aliases: ['총장', '총기장', '기장', '전체길이', '전체기장', '총길이', '옷길이'] },
  shoulder:   { label: '어깨너비',     aliases: ['어깨너비', '어깨단면', '어깨'] },
  chest:      { label: '가슴단면',     aliases: ['가슴단면', '가슴너비', '가슴둘레', '가슴', '품'] },
  sleeve:     { label: '소매길이',     aliases: ['소매길이', '소매기장', '화장', '팔길이', '소매'] },
  hem:        { label: '밑단단면',     aliases: ['밑단단면', '밑단너비', '밑단둘레', '밑단'] },
  cuff:       { label: '소매부리단면', aliases: ['소매부리단면', '소매부리너비', '소매부리', '소맷부리', '소매끝단면', '소매끝단', '소매끝', '소매밑단'] },
  armhole:    { label: '암홀',         aliases: ['암홀', '진동'] },
  sleeveW:    { label: '소매단면',     aliases: ['소매단면', '소매통', '소매폭'] },
  waist:      { label: '허리단면',     aliases: ['허리단면', '허리너비', '허리둘레', '허리'] },
  hip:        { label: '엉덩이단면',   aliases: ['엉덩이단면', '엉덩이너비', '엉덩이둘레', '힙단면', '힙둘레', '엉덩이', '힙'] },
  thigh:      { label: '허벅지단면',   aliases: ['허벅지단면', '허벅지너비', '허벅지둘레', '허벅지'] },
  rise:       { label: '밑위',         aliases: ['밑위길이', '앞밑위', '밑위'] },
  shoeLength: { label: '신발길이',     unit: 'mm', aliases: ['신발길이', '신발총길이', '아웃솔길이', '전장'] },
  shoeWidth:  { label: '신발너비',     unit: 'mm', aliases: ['신발너비', '신발폭', '발볼너비', '발볼', '볼너비', '볼넓이'] },
  footLength: { label: '발길이',       unit: 'mm', aliases: ['발길이', '권장발길이', '추천발길이'] },
  heel:       { label: '굽/솔높이',    aliases: ['굽높이', '굽/솔높이', '솔높이', '밑창높이', '아웃솔높이', '힐높이', '굽'] },
};

export const unitOf = (key) => MEASURES[key]?.unit ?? 'cm';

const TOP = ['length', 'shoulder', 'chest', 'sleeve', 'hem', 'cuff', 'armhole'];
const PANTS = ['length', 'waist', 'hip', 'thigh', 'rise', 'hem'];
const SHOES = ['shoeLength', 'shoeWidth', 'footLength', 'heel'];

// group: 캡처 읽기에 주는 힌트 (top | pants | shoes | etc)
// legacy: 예전 버전에서 쓰던 분류. 이미 그 분류인 옷에만 보여 준다.
export const CATEGORIES = {
  tee_long:    { label: '긴팔티',       group: 'top',   measures: TOP },
  tee_short:   { label: '반팔티',       group: 'top',   measures: TOP },
  knit:        { label: '니트',         group: 'top',   measures: TOP },
  shirt:       { label: '셔츠',         group: 'top',   measures: TOP },
  cardigan:    { label: '가디건',       group: 'top',   measures: TOP },
  coat:        { label: '코트',         group: 'top',   measures: TOP },
  slacks:      { label: '슬렉스',       group: 'pants', measures: PANTS },
  jeans:       { label: '청바지',       group: 'pants', measures: PANTS },
  sneakers:    { label: '신발(운동화)', group: 'shoes', measures: SHOES },
  dress_shoes: { label: '신발(구두)',   group: 'shoes', measures: SHOES },
  etc:         { label: '기타',         group: 'etc',   measures: ['length'] },
  top:         { label: '상의',   group: 'top',   legacy: true, measures: TOP },
  outer:       { label: '아우터', group: 'top',   legacy: true, measures: TOP },
  bottom:      { label: '하의',   group: 'pants', legacy: true, measures: PANTS },
  dress:       { label: '원피스', group: 'etc',   legacy: true, measures: ['length', 'shoulder', 'chest', 'waist', 'sleeve'] },
};

export const groupOf = (category) => (Object.hasOwn(CATEGORIES, category) ? CATEGORIES[category].group : 'etc');

export const BRANDS = ['마인드브릿지', '스파오', '에잇세컨즈', '무신사 스탠다드'];

export const FIT = {
  small: '작음',
  good: '딱 맞음',
  big: '큼',
};

export const COLORS = ['블랙', '화이트', '아이보리', '그레이', '차콜', '네이비', '블루', '베이지', '브라운', '카키', '그린', '레드', '핑크', '옐로우'];

/** 카테고리에 표시할 측정 키 + 해당 아이템에 실제 값이 있는 추가 키 */
export function measureKeysFor(category, values = {}) {
  const base = Object.hasOwn(CATEGORIES, category) ? CATEGORIES[category].measures : CATEGORIES.etc.measures;
  const extra = Object.keys(values ?? {}).filter((k) => !base.includes(k) && values[k] != null && Object.hasOwn(MEASURES, k));
  return [...base, ...extra];
}
