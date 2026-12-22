// The world-recap sample (matches the first reference video's route).
export const SAMPLE_TRIP = {
  title: 'Around the World',
  stops: [
    { name: 'Johor Bahru', lat: 1.4927, lon: 103.7414, cc: 'MY' },
    { name: 'Kuala Lumpur', lat: 3.139, lon: 101.6869, cc: 'MY' },
    { name: 'Beijing', lat: 39.9042, lon: 116.4074, cc: 'CN' },
    { name: 'Kuala Lumpur', lat: 3.139, lon: 101.6869, cc: 'MY' },
    { name: 'Johor Bahru', lat: 1.4927, lon: 103.7414, cc: 'MY' },
    { name: 'Singapore', lat: 1.3521, lon: 103.8198, cc: 'SG' },
    { name: 'London', lat: 51.5074, lon: -0.1278, cc: 'GB' },
    { name: 'Cardiff', lat: 51.4816, lon: -3.1791, cc: 'GB' },
    { name: 'London', lat: 51.5074, lon: -0.1278, cc: 'GB' },
    { name: 'Oslo', lat: 59.9139, lon: 10.7522, cc: 'NO' },
    { name: 'Tromsø', lat: 69.6492, lon: 18.9553, cc: 'NO' },
    { name: 'Rovaniemi', lat: 66.5039, lon: 25.7294, cc: 'FI' },
    { name: 'Helsinki', lat: 60.1699, lon: 24.9384, cc: 'FI' },
    { name: 'Tallinn', lat: 59.437, lon: 24.7536, cc: 'EE' },
    { name: 'Milan', lat: 45.4642, lon: 9.19, cc: 'IT' },
  ],
};

export const recapSample = () => structuredClone(SAMPLE_TRIP);
