// Approximate city-centre coordinates, used until full suburb data exists. Province ids match database/seeds.
export const CITIES = [
  { name: 'Johannesburg', provinceId: 3, lat: -26.2041, lng: 28.0473 }, { name: 'Pretoria', provinceId: 3, lat: -25.7479, lng: 28.2293 },
  { name: 'Cape Town', provinceId: 9, lat: -33.9249, lng: 18.4241 }, { name: 'Durban', provinceId: 4, lat: -29.8587, lng: 31.0218 },
  { name: 'Gqeberha', provinceId: 1, lat: -33.9608, lng: 25.6022 }, { name: 'Bloemfontein', provinceId: 2, lat: -29.0852, lng: 26.1596 },
  { name: 'Polokwane', provinceId: 5, lat: -23.9045, lng: 29.4689 }, { name: 'Mbombela', provinceId: 6, lat: -25.4753, lng: 30.9694 },
  { name: 'Kimberley', provinceId: 7, lat: -28.7282, lng: 24.7499 }, { name: 'Mahikeng', provinceId: 8, lat: -25.8560, lng: 25.6403 },
];
export const money = (n: number | string | null | undefined) => (n === null || n === undefined ? '' : 'R' + Number(n).toLocaleString('en-ZA'));
