// One place for every business detail, Firebase key and payment key.
// Anything left null shows as a yellow "TBD" on the page so nothing unfinished goes live unnoticed.
window.SITE = {
  name: "Dynamic Airport Parking",
  parent: "Dynamic Collision Repair",
  parentUrl: "https://dynamiccollisionprovo.com",
  airport: "PVU",
  airportLong: "Provo Municipal Airport (PVU)",

  phone: "(801) 377-7252",                         // from dynamiccollisionprovo.com
  email: null,
  address: "1671 S State St, Provo, UT 84606",     // from dynamiccollisionprovo.com
  hours: "Mon–Fri, 8 AM–5 PM",                     // SHOP hours. Confirm drop-off hours for parking.

  pricePerDay: 10,
  pricePerWeek: null,
  airportLotPerDay: 12,

  capacity: null,                                  // number of cars
  security: { gated: true, cameras: true },     // gated lot, security cameras watching vehicles at all times
  vehicleMedia: { backend: "firestore", required: true, minPhotos: 4, maxFiles: 12, maxVideoMB: 150 },   // photos/video of the car at booking

  shuttle: { vehicle: null, hours: null, earlyLateFlights: null },

  keysRequired: null,                              // true / false
  servicesWhileAway: null,                         // note: shop site says no oil changes
  launchDate: null
};

// Firebase web-app config. Firebase console → Project settings → Your apps → Web.
// While null, the site works as a brochure and account pages explain what's missing.
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyBXIIXCAw8xO1rSO2Tb5A_Al6MNjWEVzhs",   // public by design; security comes from firestore.rules
  authDomain: "dynamicairportparking.firebaseapp.com",
  projectId: "dynamicairportparking",
  storageBucket: "dynamicairportparking.firebasestorage.app",
  messagingSenderId: "7172977429",
  appId: "1:7172977429:web:ea3af0ebf623fdd7e9af1c"
};

// Payment keys — PUBLIC keys only. Secret keys go in Firebase secrets (see README), never in this file.
window.PAYMENTS = {
  stripePublishableKey: null,   // pk_live_... / pk_test_...  → card, Cash App Pay (turn on in Stripe dashboard)
  paypalClientId: null,         // PayPal REST app client id   → PayPal + Venmo buttons
  currency: "USD"
};
