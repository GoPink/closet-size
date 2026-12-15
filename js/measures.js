// 측정 항목, 카테고리, 브랜드 정의

export const MEASURES = {
  length:   { label: '총장',       aliases: ['총장', '총기장', '기장', '전체길이', '전체기장', '총길이', '옷길이'] },
  shoulder: { label: '어깨너비',   aliases: ['어깨너비', '어깨단면', '어깨'] },
  chest:    { label: '가슴단면',   aliases: ['가슴단면', '가슴너비', '가슴둘레', '가슴', '품'] },
  sleeve:   { label: '소매길이',   aliases: ['소매길이', '소매기장', '화장', '팔길이', '소매'] },
  armhole:  { label: '암홀',       aliases: ['암홀', '진동'] },
  sleeveW:  { label: '소매단면',   aliases: ['소매단면', '소매통', '소매폭'] },
  waist:    { label: '허리단면',   aliases: ['허리단면', '허리너비', '허리둘레', '허리'] },
  hip:      { label: '엉덩이단면', aliases: ['엉덩이단면', '엉덩이너비', '힙단면', '엉덩이', '힙'] },
  thigh:    { label: '허벅지단면', aliases: ['허벅지단면', '허벅지너비', '허벅지'] },
  rise:     { label: '밑위',       aliases: ['밑위길이', '앞밑위', '밑위'] },
  hem:      { label: '밑단단면',   aliases: ['밑단단면', '밑단너비', '밑단'] },
};

export const CATEGORIES = {
  top:    { label: '상의',   measures: ['length', 'shoulder', 'chest', 'sleeve'] },
  outer:  { label: '아우터', measures: ['length', 'shoulder', 'chest', 'sleeve'] },
  bottom: { label: '하의',   measures: ['length', 'waist', 'hip', 'thigh', 'rise', 'hem'] },
  dress:  { label: '원피스', measures: ['length', 'shoulder', 'chest', 'waist', 'sleeve'] },
  etc:    { label: '기타',   measures: ['length'] },
};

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
