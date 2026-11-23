// Loads the QML JavaScript library (package/contents/code/limits.js) into a node vm context, so the tests run
// the exact file the widget uses. QML's ".pragma library" line is not JavaScript, so it is dropped.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

const FILE = fileURLToPath(new URL('../package/contents/code/limits.js', import.meta.url));

export function load() {
    const src = readFileSync(FILE, 'utf8').replace(/^\.pragma library\s*$/m, '');
    const ctx = vm.createContext({});
    vm.runInContext(src, ctx, {filename: FILE});
    return ctx;
}
