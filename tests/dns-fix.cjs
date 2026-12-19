// Sandbox has no /etc/hosts, so 'localhost' does not resolve. Map it to loopback for local test tooling.
const dns = require('dns');
const origLookup = dns.lookup;
dns.lookup = function (hostname, options, cb) {
  if (hostname === 'localhost' || hostname === 'localhost.') {
    if (typeof options === 'function') { cb = options; options = {}; }
    const opts = options || {};
    if (opts.all) return process.nextTick(() => cb(null, [{ address: '127.0.0.1', family: 4 }]));
    return process.nextTick(() => cb(null, '127.0.0.1', 4));
  }
  return origLookup.call(this, hostname, options, cb);
};
const origP = dns.promises.lookup;
dns.promises.lookup = async function (hostname, options) {
  if (hostname === 'localhost' || hostname === 'localhost.') {
    const opts = options || {};
    if (opts.all) return [{ address: '127.0.0.1', family: 4 }];
    return { address: '127.0.0.1', family: 4 };
  }
  return origP.call(this, hostname, options);
};
