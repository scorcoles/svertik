// With KERNELS=1, every test runs with the Rust kernels loaded (as the editor, Play and the CLI do), to see what
// depends on which boolean operations are in use.
import { initKernels } from '../src/kernels';

if (process.env.KERNELS) await initKernels();
