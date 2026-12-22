// Fictional airfields, each borrowing its character from a real kind of place. `num` is the painted runway number,
// `elev` the field elevation in feet (used by the altimeter), `wx` the weights for the daily weather draw.
// Scenery settings are read by js/world/scenery.js.
export const AIRPORTS = {
  kestrel: { id: 'kestrel', name: 'Kestrel Fields', place: 'Rural Midlands', num: '27', hdg: 270, RL: 2700, elev: 312,
    line: 'Hedgerows, woodland and a long forgiving runway.', theme: 'farmland',
    wx: { clear: 3, scattered: 4, overcast: 3, rain: 3, mist: 2, fog: 1, squall: 1 } },
  valsera: { id: 'valsera', name: 'Valsera', place: 'Eastern Alps', num: '08', hdg: 80, RL: 2300, elev: 1906,
    line: 'A valley floor with peaks close on both sides.', theme: 'alpine',
    wx: { clear: 4, scattered: 4, overcast: 2, mist: 2, lowcloud: 1, snow: 2 } },
  skerry: { id: 'skerry', name: 'Skerryvoe', place: 'North Atlantic', num: '33', hdg: 330, RL: 2000, elev: 18,
    line: 'A windy island strip with the sea at both ends.', theme: 'island',
    wx: { scattered: 3, overcast: 3, rain: 3, lowcloud: 2, squall: 3, mist: 1, clear: 1 } },
  mesa: { id: 'mesa', name: 'Mesa Colorada', place: 'High desert', num: '17', hdg: 170, RL: 3300, elev: 1240,
    line: 'Red rock, hot light and three kilometres of concrete.', theme: 'desert',
    wx: { clear: 7, scattered: 3, dust: 2 } },
  meridian: { id: 'meridian', name: 'Meridian Harbour', place: 'Pearl Coast', num: '13', hdg: 130, RL: 2800, elev: 22,
    line: 'Towers on one side, open water on the other.', theme: 'harbour',
    wx: { clear: 2, scattered: 4, overcast: 2, rain: 3, mist: 2, squall: 1 } },
  malora: { id: 'malora', name: 'Malora Atoll', place: 'Indian Ocean', num: '18', hdg: 180, RL: 2200, elev: 6,
    line: 'A ribbon of coral sand in a turquoise lagoon.', theme: 'atoll',
    wx: { clear: 5, scattered: 5, rain: 2, squall: 1 } },
  nordlys: { id: 'nordlys', name: 'Nordlys', place: 'Arctic coast', num: '05', hdg: 50, RL: 2400, elev: 96,
    line: 'Snowfields beside a fjord, and aurora on clear nights.', theme: 'arctic',
    wx: { clear: 4, scattered: 2, overcast: 2, snow: 4, lowcloud: 1 } },
};
export const AIRPORT_IDS = Object.keys(AIRPORTS);
