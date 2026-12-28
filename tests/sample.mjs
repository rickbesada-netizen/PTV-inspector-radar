// A small made-up timetable on real station names. Used by tests only; the real one is built from PTV's GTFS data.
export function sample(day) {
  const pak = 'Town Hall,Anzac,Malvern,Caulfield,Carnegie,Murrumbeena,Hughesdale,Oakleigh,Huntingdale,Clayton,Westall,Springvale,Sandown Park,Noble Park,Yarraman,Dandenong'.split(',');
  const fra = 'Flinders Street,Richmond,South Yarra,Malvern,Caulfield,Glen Huntly,Ormond,McKinnon,Bentleigh,Moorabbin'.split(',');
  const stations = [...new Set([...pak, ...fra, 'Officer', 'Bell', 'Box Hill', 'Middle Footscray', 'Footscray'])].sort();
  const ix = a => a.map(n => stations.indexOf(n)), off = n => Array.from({ length: n }, (_, i) => i * 3);
  const patterns = [ix(pak), ix([...pak].reverse()), ix(fra), ix([...fra].reverse())], trips = [];
  for (let m = 300; m < 1470; m += 10) trips.push([0, 0, 0, 0, m], [0, 0, 1, 0, m + 5], [1, 0, 2, 1, m + 2], [1, 0, 3, 1, m + 7]);
  return { built: 'sample', stations, routes: [{ name: 'Pakenham', color: '#279FD5' }, { name: 'Frankston', color: '#028430' }], patterns, offsets: [off(pak.length), off(fra.length)], days: Object.fromEntries([-1, 0, 1].map(d => [new Date(day + d * 86400000).toISOString().slice(0, 10).replace(/-/g, ''), [0]])), trips };
}
