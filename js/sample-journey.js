// Itinerary read off the second reference video (Video-33813.mp4), in order.
// mode = how you travelled INTO that stop. Coordinates are approximate.
const P = {
  batangas: ['Batangas', 13.7565, 121.0583], qc: ['Quezon City', 14.676, 121.0437], tanay: ['Tanay', 14.498, 121.285],
  lipa: ['Lipa City', 13.9411, 121.1631], sanNarciso: ['San Narciso', 13.5677, 122.5653], mulanay: ['Mulanay', 13.5222, 122.404],
  manila: ['Manila', 14.5995, 120.9842], cdo: ['Cagayan De Oro City', 8.4542, 124.6319], bukidnon: ['Bukidnon', 8.1575, 125.1278],
  palawan: ['Palawan', 9.8349, 118.7384], elNido: ['El Nido', 11.1784, 119.393], narra: ['Narra', 9.27, 118.403],
  pps: ['Puerto Princesa', 9.7392, 118.7353], cavite: ['Cavite', 14.4791, 120.897], iloilo: ['Iloilo City', 10.7202, 122.5621],
  igbaras: ['Igbaras', 10.7167, 122.2667], guimaras: ['Guimaras Island', 10.5929, 122.5877], clark: ['Clark International Airport (CRK)', 15.1859, 120.56],
  basco: ['Basco', 20.4487, 121.9702], sabtang: ['Sabtang Island', 20.338, 121.875], itbayat: ['Itbayat Island', 20.786, 121.84],
  balabac: ['Balabac', 7.987, 117.064], sanVicente: ['San Vicente', 10.527, 119.253], rizal: ['Rizal', 8.92, 117.52],
  mantalingahan: ['Mount Mantalingahan', 8.8056, 117.6722], cebu: ['Cebu', 10.3157, 123.8854], siargao: ['Siargao Island', 9.784, 126.156],
  hanoi: ['Hanoi', 21.0278, 105.8342], sapa: ['Sa Pa', 22.3364, 103.8438], bacolod: ['Bacolod', 10.6765, 122.9509],
  batangasCity: ['Batangas City', 13.7565, 121.0583], dumaguete: ['Dumaguete City', 9.3068, 123.3054], laguna: ['Laguna', 14.2786, 121.4161],
  camiguin: ['Camiguin Island', 9.25, 124.7167], sariaya: ['Sariaya', 13.9631, 121.5262], shanghai: ['Shanghai', 31.2304, 121.4737],
  hinigaran: ['Hinigaran', 10.2706, 122.8506], jimalalud: ['Jimalalud', 9.9792, 123.2], kabankalan: ['Kabankalan City', 9.9906, 122.8144],
  kawasan: ['Kawasan Falls', 9.8059, 123.3747], bali: ['Bali', -8.65, 115.2167], eastJava: ['East Java', -7.7543, 113.2159],
  bromo: ['Mount Bromo', -7.9425, 112.953], ijen: ['Kawah Ijen', -8.0583, 114.2422], munduk: ['Munduk Moding Plantation Nature Resort', -8.2731, 115.0631],
  benguet: ['Benguet', 16.455, 120.588], pulag: ['Mount Pulag', 16.5966, 120.8939], malaysia: ['Malaysia', 2.1896, 102.2501],
  ruma: ['RUMA Hotel and Residences', 3.1569, 101.716],
};
const CC = { hanoi: 'VN', sapa: 'VN', shanghai: 'CN', bali: 'ID', eastJava: 'ID', bromo: 'ID', ijen: 'ID', munduk: 'ID', malaysia: 'MY', ruma: 'MY' };
const ROUTE = `batangas
qc bus|tanay motorbike|lipa motorbike|sanNarciso car|mulanay motorbike|manila bus
cdo plane|bukidnon bus|manila plane|palawan plane|elNido bus|narra bus|pps bus|manila plane
cavite car|iloilo plane|igbaras motorbike|guimaras ferry|iloilo ferry|manila plane|batangas bus|clark bus
basco plane|sabtang ferry|basco ferry|itbayat ferry|basco ferry|clark plane|batangas bus|manila bus
palawan plane|balabac bus|sanVicente bus|elNido bus|pps bus|rizal bus|mantalingahan walk|pps bus
cebu plane|siargao plane|manila plane|palawan plane|manila plane|hanoi plane|sapa bus|hanoi bus|manila plane
sanNarciso bus|manila bus|bacolod plane|batangasCity plane|manila bus|dumaguete plane|cebu ferry|dumaguete ferry
manila plane|laguna bus|manila bus|palawan plane|manila plane|cdo plane|bukidnon bus|camiguin ferry|cdo ferry
manila plane|batangas bus|sariaya motorbike|manila bus|shanghai plane|manila plane|bacolod plane|hinigaran car
jimalalud car|kabankalan car|manila plane|batangas bus|manila bus|bacolod plane|cebu plane|kawasan car|bacolod plane
manila plane|bali plane|eastJava car|bromo walk|ijen car|bali car|munduk car|manila plane|benguet bus|pulag walk
manila bus|malaysia plane|ruma bus|manila plane|batangas bus|manila bus|siargao plane`;

export function journeySample() {
  const stops = ROUTE.split(/[|\n]/).map((tok) => tok.trim()).filter(Boolean).map((tok) => {
    const [key, mode] = tok.split(/\s+/);
    const [name, lat, lon] = P[key];
    const s = { name, lat, lon, cc: CC[key] || 'PH' };
    if (mode) s.mode = mode;
    return s;
  });
  return { title: '', stops };
}
