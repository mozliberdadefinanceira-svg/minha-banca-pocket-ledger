CREATE OR REPLACE FUNCTION public.app_propagate_manual_access() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u jsonb:=new.data; uid text:=split_part(new.path,'/',2); deadline timestamptz; paid_exp timestamptz; temp_exp timestamptz; active boolean:=false; admin_uid text; rid text;
BEGIN
 IF split_part(new.path,'/',1)<>'users' OR array_length(string_to_array(new.path,'/'),1)<>2 THEN RETURN new; END IF;
 IF TG_OP='UPDATE' AND (new.data->'temporaryAccessExpiresAt') IS NOT DISTINCT FROM (old.data->'temporaryAccessExpiresAt') AND (new.data->'subscriptionExpiresAt') IS NOT DISTINCT FROM (old.data->'subscriptionExpiresAt') AND (new.data->'paymentStatus') IS NOT DISTINCT FROM (old.data->'paymentStatus') THEN RETURN new; END IF;
 BEGIN paid_exp:=(u->>'subscriptionExpiresAt')::timestamptz; EXCEPTION WHEN OTHERS THEN paid_exp:=NULL; END;
 IF coalesce(u->>'subscriptionStatus','') NOT IN ('cancelled','canceled','rejected') AND NOT coalesce((u->>'isCancelled')::boolean,false) THEN deadline:=paid_exp; END IF;
 IF u->>'paymentStatus'='pending_review' THEN
   BEGIN temp_exp:=(u->>'temporaryAccessExpiresAt')::timestamptz; EXCEPTION WHEN OTHERS THEN temp_exp:=NULL; END;
   deadline:=greatest(deadline,temp_exp);
 END IF;
 active:=coalesce(deadline>now(),false);
 UPDATE public.app_docs SET data=data||jsonb_build_object('ownerHasActivePlan',active,'ownerAccessExpiresAt',deadline,'ownerSubscriptionExpiresAt',deadline,'ownerSubscriptionPlan',CASE WHEN temp_exp>now() THEN u->>'temporaryPlan' ELSE u->>'subscriptionPlan' END,'ownerSubscriptionStatus',CASE WHEN active THEN 'active' ELSE 'expired' END) WHERE root='bancas' AND (data->>'ownerUid'=uid OR (split_part(path,'/',3)='memberships' AND data->>'addedByUid'=uid));
 IF u->>'paymentStatus'='pending_review' AND (TG_OP='INSERT' OR (new.data->'pendingReceiptId') IS DISTINCT FROM (old.data->'pendingReceiptId')) THEN
  rid:=u->>'pendingReceiptId';
  FOR admin_uid IN SELECT coalesce(m.legacy_uid,ur.user_id::text) FROM public.user_roles ur LEFT JOIN public.legacy_uid_map m ON m.auth_id=ur.user_id WHERE ur.role='admin' LOOP
   INSERT INTO public.app_docs(path,data) VALUES('system_notifications/receipt_new_'||rid||'_'||admin_uid,jsonb_build_object('id','receipt_new_'||rid||'_'||admin_uid,'targetUserUid',admin_uid,'targetRole','admin','title','Novo comprovativo • Pendente','body','Um comprovativo aguarda aprovação manual. Confira o titular e o plano.','type','new_receipt','category','sistema','actionTab','administracao','receiptId',rid,'createdAt',now(),'read',false)) ON CONFLICT(path) DO NOTHING;
  END LOOP;
 END IF;
 RETURN new;
END $$;
CREATE TRIGGER app_propagate_manual_access AFTER INSERT OR UPDATE ON public.app_docs FOR EACH ROW EXECUTE FUNCTION public.app_propagate_manual_access();