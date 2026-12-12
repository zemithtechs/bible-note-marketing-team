Find creator leads for the format in $ARGUMENTS.

1. Use the brief-writer agent if no brief exists yet for that format.
2. Use the creator-scout agent to find and score leads and write creators/approval-queue.md.
3. Do not contact anyone. Stop and tell the founder the queue is ready.
4. Check the agent wrote its run file in reports/runs/, then run `python tools/dashboard_sync.py`. If it says the dashboard is not connected, tell the founder in one line and carry on.
