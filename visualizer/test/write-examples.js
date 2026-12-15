// Prints one example as path-file JSON:  jsc -m test/write-examples.js -- <example id>
import { EXAMPLES } from '../js/core/examples.js';
import { serializePathFile } from '../js/core/pathfile.js';
const id = typeof scriptArgs !== 'undefined' ? scriptArgs[0] : (typeof arguments !== 'undefined' ? arguments[0] : null);
if (id === 'list') print(EXAMPLES.map((e) => e.id).join('\n'));
else {
  const ex = EXAMPLES.find((e) => e.id === id);
  if (!ex) { print('unknown example ' + id); quit(1); }
  // print() adds a newline; serializePathFile already ends with one.
  print(serializePathFile(ex.doc).replace(/\n$/, ''));
}
