// Supabase-Zugang für die Selbst-Anmeldung der Gäste.
// Nur die öffentliche URL und der Publishable Key gehören hierher, die sind
// zum Veröffentlichen gedacht. Die Datenbank lässt den Browser nur die
// Mörderspiel-Funktionen aufrufen (siehe supabase/schema.sql).
// Leer lassen = ohne Selbst-Anmeldung (Spielleitung tippt die Namen ein).
const MS_CONFIG = {
  // Motto, steht oben auf allen Seiten und ist der vorgeschlagene Partyname
  motto: 'Friendsmas Party Marie & Jan',
  supabaseUrl: '',
  supabaseKey: '',
};
