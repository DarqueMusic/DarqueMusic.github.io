// Family Room page configuration.
//
// tokenEndpoint: the token-minting Supabase Edge Function (live since
// Dec 6, 2026 — see ../BUILD-STATUS.md).
//
// Doorbell (Step 3): subscribeEndpoint stores this phone's Web Push
// subscription, knockEndpoint rings everyone else's phones.
// vapidPublicKey is the doorbell's PUBLIC key — safe to publish; the
// matching private key exists only as a Supabase function secret.
//
// gate: leave empty for the standalone v1. If the services are later run
// with FAMILY_ROOM_GATE set, put the same value here.
window.FAMILY_ROOM_CONFIG = {
  tokenEndpoint:
    "https://nncqiqypaegnxdngdeld.supabase.co/functions/v1/family-room-token",
  subscribeEndpoint:
    "https://nncqiqypaegnxdngdeld.supabase.co/functions/v1/family-room-subscribe",
  knockEndpoint:
    "https://nncqiqypaegnxdngdeld.supabase.co/functions/v1/family-room-knock",
  vapidPublicKey:
    "BAAY5DdgeWl3OcdHSIedCQAgfRvpp1E8yQ258MsEKeEPICFmqMG--X9JdZ1eL4NlMac1hnFzO-zhvrc4CHy4QcQ",
  gate: "",
};
