"""python -m automation.workflows.run [args] — prints JSON result to stdout."""
import argparse
import json

from automation.workflows.cli_actor import CliActor
from automation.workflows.graph import resume_graph, run_graph
from automation.workflows.jd_fetch import fetch_jd, fetch_page


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--company',   required=True)
    p.add_argument('--job-url',   required=True)
    p.add_argument('--job-title', default='')
    p.add_argument('--thread-id', default='')
    p.add_argument('--mode',      default='explore', choices=['explore', 'resume', 'fetch-jd', 'fetch-page'])
    p.add_argument('--playbook',  default='')
    p.add_argument('--profile',   default='{}')  # JSON string
    p.add_argument('--root',      default='')
    args = p.parse_args()

    actor = CliActor(session=args.thread_id or None)
    try:
        if args.mode == 'fetch-page':
            result = fetch_page(actor, args.job_url)
        elif args.mode == 'fetch-jd':
            result = fetch_jd(actor, args.job_url)
        else:
            state = {
                'root':      args.root,
                'company':   args.company,
                'thread_id': args.thread_id,
                'job': {
                    'job_url':   args.job_url,
                    'job_title': args.job_title,
                },
                'applicant': json.loads(args.profile),
                'playbook':  args.playbook,
            }
            if args.mode == 'resume':
                result = resume_graph(state, actor)
            else:
                result = run_graph(state, actor)
    finally:
        actor.close()
    print(json.dumps(result), flush=True)


if __name__ == '__main__':
    main()
