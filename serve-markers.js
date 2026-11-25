// Hands the TV the intros and credits scan.py found, from the NAS: markers.json beside this file,
// read afresh each time so a new scan needs no restart, and nothing else from the folder, where
// shows.txt names what's in the library. Started at boot by DSM's Task Scheduler:
//   node /volume1/media/hotaru/serve-markers.js
const http = require('http');
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, 'markers.json');
http
  .createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.url.split('?')[0] !== '/markers.json') return res.writeHead(404).end();
    fs.readFile(file, (err, body) => {
      if (err) return res.writeHead(404).end();
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' }).end(body);
    });
  })
  .listen(8090);
