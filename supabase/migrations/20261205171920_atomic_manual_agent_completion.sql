create or replace function public.complete_manual_agent_run(p_run uuid,p_org uuid,p_text text,p_model text,p_input integer,p_output integer)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if p_text is null or length(p_text) not between 1 and 100000 or p_model is null or length(p_model)>200 or p_input<0 or p_output<0 then raise exception 'INVALID_RESULT'; end if;
 update public.agent_runs set status='succeeded',output=jsonb_build_object('text',p_text,'model',p_model),tokens_input=p_input,tokens_output=p_output,finished_at=now(),updated_at=now() where id=p_run and organization_id=p_org and status='running' and trigger_source='manual';
 if not found then raise exception 'RUN_NOT_RUNNING'; end if;
 insert into public.usage_events(organization_id,agent_run_id,metric,quantity,unit) values(p_org,p_run,'agent_execution',1,'count');
 if p_input is not null then insert into public.usage_events(organization_id,agent_run_id,metric,quantity,unit) values(p_org,p_run,'input_tokens',p_input,'tokens'); end if;
 if p_output is not null then insert into public.usage_events(organization_id,agent_run_id,metric,quantity,unit) values(p_org,p_run,'output_tokens',p_output,'tokens'); end if;
end; $$;
revoke all on function public.complete_manual_agent_run(uuid,uuid,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.complete_manual_agent_run(uuid,uuid,text,text,integer,integer) to service_role;
revoke insert,update,delete,truncate on public.agent_runs,public.usage_events from anon,authenticated;
