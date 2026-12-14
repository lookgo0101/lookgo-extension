import { installCopyCapture } from './copy';
import { installPasteGuard } from './paste';
import { initState } from './state';

// Register listeners at document_start, before page scripts; state loads asynchronously.
installCopyCapture();
installPasteGuard();
void initState().catch(() => {
  // storage unavailable: stay not-ready, so we never interfere with pastes
});
