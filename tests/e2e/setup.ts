import { equip } from './helpers';

/** The server that the tests share is up by now. */
export default () => equip(process.env.E2E_DATA_DIR!);
