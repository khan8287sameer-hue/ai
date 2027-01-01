import sqlite3
c = sqlite3.connect('data/elevyn.db')
tables = [r[0] for r in c.execute("select name from sqlite_master where type='table' and (name like 'case%' or name like 'report%' or name like 'audit_chain%' or name like 'automation%' or name like 'playbook_runs%' or name like 'prompt_templates%' or name like 'webhook%' or name like 'plugin_registry%' or name like 'backup_records%') order by name")]
for t in tables:
    cols = [r[1] for r in c.execute(f'pragma table_info({t})')]
    print(f'{t}: {cols}')