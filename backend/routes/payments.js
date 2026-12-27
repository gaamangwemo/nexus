// The Credit Store (Stripe credit purchases) has been removed from the platform.
// This module is left as an empty router so an old require of it cannot crash the
// server; it is no longer mounted in server.js. Safe to delete.
const express = require('express');

const router = express.Router();

module.exports = router;
