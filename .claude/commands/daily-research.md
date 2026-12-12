Run the daily research pass.

1. Use the market-researcher agent. Rotate three audience groups from strategy/ICP.md.
2. Save findings in research/ as the agent instructions say.
3. Finish by writing a 5 line summary to reports/YYYY-MM-DD-daily.md: new formats found, new phrases, anything worth testing today, money spent (should be $0 unless approved).
4. Check the agent wrote its run file in reports/runs/, then run `python tools/dashboard_sync.py`. If it says the dashboard is not connected, tell the founder in one line and carry on.
