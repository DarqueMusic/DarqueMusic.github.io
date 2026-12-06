// Family Room page configuration.
//
// tokenEndpoint: where the token-minting service lives. The value below is
// the expected Supabase Edge Function URL for the household project
// (darque-watch-relay, ref nncqiqypaegnxdngdeld) once the function is
// deployed — it is a PLACEHOLDER until deployment is confirmed. If the Node
// fallback service is used instead, point this at its /token URL.
//
// gate: leave empty for the standalone v1. If the token service is later run
// with FAMILY_ROOM_GATE set, put the same value here.
window.FAMILY_ROOM_CONFIG = {
  tokenEndpoint:
    "https://nncqiqypaegnxdngdeld.supabase.co/functions/v1/family-room-token",
  gate: "",
};
