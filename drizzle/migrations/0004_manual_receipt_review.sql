CREATE OR REPLACE FUNCTION public.app_manual_payment(_action text, _uid text, _payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  u jsonb; r jsonb; p jsonb; ref jsonb; partner jsonb;
  receipt_path text; receipt_id text; customer_uid text; partner_uid text; second_uid text;
  plan text; country text; curr text; now_at timestamptz := clock_timestamp(); expiry timestamptz; temp_exp timestamptz;
  amount numeric; rate numeric; reward_amount numeric; reward_id text; total_reward numeric := 0;
  days integer; depth integer; renewal boolean; reason text; old_exp timestamptz;
BEGIN
  IF _action NOT IN ('submit','approve','reject') THEN RAISE EXCEPTION 'Ação inválida'; END IF;
  IF _action <> 'submit' AND NOT EXISTS (SELECT 1 FROM public.user_roles ur LEFT JOIN public.legacy_uid_map m ON m.auth_id=ur.user_id WHERE ur.role='admin' AND coalesce(m.legacy_uid,ur.user_id::text)=_uid) THEN RAISE EXCEPTION 'Permissão insuficiente'; END IF;
  IF _action='submit' THEN
    customer_uid := _uid;
    SELECT data INTO u FROM public.app_docs WHERE path='users/'||_uid FOR UPDATE;
    IF u IS NULL THEN RAISE EXCEPTION 'Conta não encontrada'; END IF;
    IF length(trim(coalesce(_payload->>'holderName',''))) NOT BETWEEN 2 AND 150 THEN RAISE EXCEPTION 'Informe o nome do titular'; END IF;
    IF coalesce(_payload->>'image','')='' AND trim(coalesce(_payload->>'text',''))='' THEN RAISE EXCEPTION 'Envie o comprovativo'; END IF;
    IF length(coalesce(_payload->>'text',''))>10000 OR length(coalesce(_payload->>'image',''))>7500000 THEN RAISE EXCEPTION 'Comprovativo demasiado grande'; END IF;
    plan := _payload->>'planId'; country := CASE WHEN u->>'country'='BR' THEN 'BR' ELSE 'MZ' END;
    curr := CASE WHEN country='BR' THEN 'BRL' ELSE 'MZN' END;
    days := CASE plan WHEN 'teste' THEN 7 WHEN 'mensal' THEN 30 WHEN 'trimestral' THEN 90 WHEN 'semestral' THEN 180 WHEN 'anual' THEN 365 WHEN 'bianual' THEN 730 ELSE 0 END;
    IF days=0 THEN RAISE EXCEPTION 'Plano inválido'; END IF;
    amount := CASE WHEN country='BR' THEN CASE plan WHEN 'teste' THEN 2.97 WHEN 'mensal' THEN 19.90 WHEN 'trimestral' THEN 49.90 WHEN 'semestral' THEN 89.90 WHEN 'anual' THEN 159.90 ELSE 279.90 END ELSE CASE plan WHEN 'teste' THEN 15 WHEN 'mensal' THEN 100 WHEN 'trimestral' THEN 270 WHEN 'semestral' THEN 500 WHEN 'anual' THEN 900 ELSE 1500 END END;
    SELECT doc_id, data INTO receipt_id, r FROM public.app_docs WHERE root='receipts' AND data->>'userId'=_uid AND data->>'status'='pending_review' ORDER BY created_at DESC LIMIT 1;
    IF receipt_id IS NOT NULL THEN
      RETURN jsonb_build_object('receiptId',receipt_id,'user',u,'status','pending_review','alreadySubmitted',true);
    END IF;
    receipt_id := 'receipt_'||_uid||'_'||replace(gen_random_uuid()::text,'-','');
    receipt_path := 'receipts/'||receipt_id;
    temp_exp := now_at + interval '24 hours';
    r := jsonb_build_object('id',receipt_id,'type','subscription','userId',_uid,'userName',coalesce(u->>'fullName',u->>'shopName','Cliente'),'userPhone',coalesce(u->>'phone',''),'userCountry',country,'holderName',trim(_payload->>'holderName'),'planId',plan,'planName',_payload->>'planName','amount',amount,'expectedAmount',amount,'currency',curr,'durationDays',days,'duration',days||' dias','timestamp',now_at,'fileData',coalesce(_payload->>'image',''),'fileType',coalesce(_payload->>'mimeType',''),'fileName',coalesce(_payload->>'fileName',''),'textContent',coalesce(_payload->>'text',''),'transactionId',CASE WHEN length(trim(coalesce(_payload->>'text','')))<=200 THEN trim(coalesce(_payload->>'text','')) ELSE '' END,'paymentMethod',_payload->>'paymentMethod','status','pending_review','adminViewed',false,'temporaryAccessExpiresAt',temp_exp,'timeline',jsonb_build_array(jsonb_build_object('timestamp',now_at,'action','envio_comprovante','actor','utilizador','message','Comprovativo recebido para revisão manual.')));
    INSERT INTO public.app_docs(path,data) VALUES(receipt_path,r);
    u := u || jsonb_build_object('paymentStatus','pending_review','pendingReceiptId',receipt_id,'temporaryPlan',plan,'temporaryAccessStartedAt',now_at,'temporaryAccessExpiresAt',temp_exp,'isCancelled',false,'updatedAt',floor(extract(epoch from now_at)*1000));
    UPDATE public.app_docs SET data=u WHERE path='users/'||_uid;
  ELSE
    receipt_id := _payload->>'receiptId'; receipt_path := 'receipts/'||receipt_id;
    SELECT data INTO r FROM public.app_docs WHERE path=receipt_path FOR UPDATE;
    IF r IS NULL OR r->>'type'='lilas_purchase' THEN RAISE EXCEPTION 'Comprovativo de assinatura não encontrado'; END IF;
    customer_uid := r->>'userId';
    SELECT data INTO u FROM public.app_docs WHERE path='users/'||customer_uid FOR UPDATE;
    IF u IS NULL THEN RAISE EXCEPTION 'Conta não encontrada'; END IF;
    IF r->>'status'='confirmed' AND _action='approve' THEN RETURN jsonb_build_object('receiptId',receipt_id,'user',u,'status','confirmed','alreadyReviewed',true); END IF;
    IF r->>'status' NOT IN ('pending_review','pending','error','rejected_ia','approved_ia') THEN RAISE EXCEPTION 'Este comprovativo já foi revisto ou ainda não foi enviado'; END IF;
    IF coalesce(r->>'fileData','')='' AND coalesce(r->>'textContent','')='' THEN RAISE EXCEPTION 'O comprovativo ainda não foi enviado'; END IF;
    IF _action='reject' THEN
      reason := trim(coalesce(_payload->>'reason',''));
      IF length(reason) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Informe o motivo da rejeição'; END IF;
      r := r||jsonb_build_object('status','cancelled','rejectionReason',reason,'cancellationReason',reason,'cancelledAt',now_at,'cancelledBy',_uid);
      IF u->>'pendingReceiptId'=receipt_id OR u->>'paymentStatus' IS DISTINCT FROM 'pending_review' THEN
        u := u||jsonb_build_object('paymentStatus','rejected','temporaryPlan',null,'temporaryAccessExpiresAt',null,'pendingReceiptId',null,'lastCancellationReason',reason,'lastCancelledAt',now_at);
      END IF;
    ELSE
      plan := r->>'planId'; curr := coalesce(r->>'currency',CASE WHEN r->>'userCountry'='BR' THEN 'BRL' ELSE 'MZN' END); amount := coalesce((r->>'amount')::numeric,0);
      days := CASE plan WHEN 'teste' THEN 7 WHEN 'mensal' THEN 30 WHEN 'trimestral' THEN 90 WHEN 'semestral' THEN 180 WHEN 'anual' THEN 365 WHEN 'bianual' THEN 730 WHEN 'dois_anos' THEN 730 ELSE 0 END;
      IF days=0 OR amount<=0 THEN RAISE EXCEPTION 'Plano ou valor inválido'; END IF;
      IF coalesce(r->>'transactionId','') NOT IN ('','N/D') AND EXISTS(SELECT 1 FROM public.app_docs WHERE root='receipts' AND path<>receipt_path AND data->>'status'='confirmed' AND data->>'transactionId'=r->>'transactionId') THEN RAISE EXCEPTION 'Este ID de transação já foi aprovado'; END IF;
      BEGIN old_exp := (u->>'subscriptionExpiresAt')::timestamptz; EXCEPTION WHEN OTHERS THEN old_exp := NULL; END;
      expiry := greatest(now_at,coalesce(old_exp,now_at))+make_interval(days=>days);
      u := u||jsonb_build_object('subscriptionPlan',plan,'subscriptionStatus',CASE WHEN plan='teste' THEN 'trial' ELSE 'active' END,'subscriptionStartedAt',now_at,'subscriptionExpiresAt',expiry,'subscriptionActivatedAt',now_at,'paymentStatus','confirmed','pendingReceiptId',null,'temporaryPlan',null,'temporaryAccessExpiresAt',null,'isCancelled',false,'blocked',false,'blockedReason',null,'lastCancellationReason',null,'updatedAt',floor(extract(epoch from now_at)*1000));
      r := r||jsonb_build_object('status','confirmed','adminConfirmed',true,'approvedAt',now_at,'approvedBy',_uid,'paidAmount',amount);
    END IF;
    r := r||jsonb_build_object('timeline',coalesce(r->'timeline','[]'::jsonb)||jsonb_build_array(jsonb_build_object('timestamp',now_at,'action',CASE WHEN _action='approve' THEN 'confirmacao_manual' ELSE 'rejeicao_manual' END,'actor',_uid,'message',CASE WHEN _action='approve' THEN 'Pagamento aprovado. O período contratado começa agora.' ELSE 'Pagamento rejeitado: '||reason END)),'updatedAt',floor(extract(epoch from now_at)*1000));
    UPDATE public.app_docs SET data=r WHERE path=receipt_path;
    UPDATE public.app_docs SET data=u WHERE path='users/'||customer_uid;
  END IF;
  partner_uid := nullif(u->>'referredByPartnerUid','');
  SELECT data INTO ref FROM public.app_docs WHERE path='referrals/'||customer_uid FOR UPDATE;
  partner_uid := coalesce(partner_uid,nullif(ref->>'partnerUid',''));
  IF partner_uid IS NOT NULL AND partner_uid<>customer_uid THEN
    ref := coalesce(ref,jsonb_build_object('id',customer_uid,'referredUid',customer_uid,'referredName',coalesce(u->>'fullName',u->>'shopName'),'referredPhone',u->>'phone','referredCountry',u->>'country','partnerUid',partner_uid,'partnerCode',u->>'referredByPartnerCode','createdAt',now_at));
    IF _action='submit' THEN
      ref := ref||jsonb_build_object('paymentReviewStatus','pending_review','pendingReceiptId',receipt_id,'planName',r->>'planName');
    ELSIF _action='reject' THEN
      ref := ref||jsonb_build_object('paymentReviewStatus','rejected','rejectionReason',reason,'pendingReceiptId',null);
    ELSE
      SELECT data INTO partner FROM public.app_docs WHERE path='users/'||partner_uid FOR UPDATE;
      second_uid := nullif(partner->>'referredByPartnerUid','');
      renewal := EXISTS(SELECT 1 FROM public.app_docs WHERE root='rewards' AND data->>'referredUid'=customer_uid AND data->>'status'<>'cancelado');
      IF plan<>'teste' THEN
        FOR depth IN 1..2 LOOP
          IF depth=2 THEN partner_uid:=second_uid; END IF;
          IF partner_uid IS NULL OR partner_uid=customer_uid THEN CONTINUE; END IF;
          SELECT data INTO partner FROM public.app_docs WHERE path='users/'||partner_uid;
          rate := CASE WHEN depth=1 THEN CASE WHEN renewal THEN 0.20 ELSE 0.50 END ELSE CASE WHEN renewal THEN 0.05 ELSE 0.10 END END;
          reward_amount := round(amount*rate,2); total_reward:=total_reward+reward_amount;
          reward_id:='reward_'||receipt_id||'_'||partner_uid;
          INSERT INTO public.app_docs(path,data) VALUES('rewards/'||reward_id,jsonb_build_object('id',reward_id,'uid',partner_uid,'partnerUid',partner_uid,'partnerCode',partner->>'partnerCode','referredUid',customer_uid,'referredName',coalesce(u->>'fullName',u->>'shopName'),'referredCountry',u->>'country','partnerCountry',partner->>'country','paymentId',receipt_id,'receiptId',receipt_id,'planId',plan,'planName',r->>'planName','paymentAmount',amount,'currency',CASE WHEN curr='BRL' THEN 'R$' ELSE 'MT' END,'currencyCode',curr,'type',CASE WHEN renewal THEN 'renovacao' ELSE 'primeira_assinatura' END,'commissionRate',rate,'rewardAmount',reward_amount,'status','pendente','createdAt',now_at,'unlockAt',now_at+interval '24 hours')) ON CONFLICT(path) DO NOTHING;
          INSERT INTO public.app_docs(path,data) VALUES('system_notifications/payment_approved_'||receipt_id||'_'||partner_uid,jsonb_build_object('id','payment_approved_'||receipt_id||'_'||partner_uid,'targetUserUid',partner_uid,'title','Pagamento aprovado','body','A comissão foi gerada na moeda do pagamento e fica em retenção por 24 horas.','type','payment_approved','category','parceiros','actionTab','parceiros','createdAt',now_at,'read',false));
        END LOOP;
      END IF;
      ref := ref||jsonb_build_object('paymentReviewStatus','confirmed','pendingReceiptId',null,'firstSubscriptionPaid',plan<>'teste','status','assinatura_confirmada','planName',r->>'planName','paymentCurrency',CASE WHEN curr='BRL' THEN 'R$' ELSE 'MT' END,'totalRewardsAmount',coalesce((ref->>'totalRewardsAmount')::numeric,0)+total_reward,'totalPaidAmount',coalesce((ref->>'totalPaidAmount')::numeric,0)+amount,'totalRenewalsCount',coalesce((ref->>'totalRenewalsCount')::integer,0)+CASE WHEN renewal THEN 1 ELSE 0 END,'lastPaymentDate',now_at);
    END IF;
    INSERT INTO public.app_docs(path,data) VALUES('referrals/'||customer_uid,ref) ON CONFLICT(path) DO UPDATE SET data=excluded.data;
    IF _action='reject' THEN
      partner_uid:=ref->>'partnerUid';
      INSERT INTO public.app_docs(path,data) VALUES('system_notifications/payment_rejected_'||receipt_id||'_'||partner_uid,jsonb_build_object('id','payment_rejected_'||receipt_id||'_'||partner_uid,'targetUserUid',partner_uid,'title','Pagamento da indicação rejeitado','body','Motivo: '||reason||'. Nenhuma comissão foi gerada.','type','payment_rejected','category','parceiros','actionTab','parceiros','createdAt',now_at,'read',false));
    END IF;
  END IF;
  IF _action<>'submit' THEN
    INSERT INTO public.app_docs(path,data) VALUES('system_notifications/payment_'||_action||'_'||receipt_id,jsonb_build_object('id','payment_'||_action||'_'||receipt_id,'targetUserUid',customer_uid,'title',CASE WHEN _action='approve' THEN 'Pagamento aprovado' ELSE 'Pagamento rejeitado' END,'body',CASE WHEN _action='approve' THEN 'O seu plano foi aprovado e o período contratado começa agora.' ELSE 'Motivo: '||reason||'. O acesso temporário terminou; os seus dados foram preservados.' END,'type','payment_review','category','sistema','createdAt',now_at,'read',false));
  END IF;
  RETURN jsonb_build_object('receiptId',receipt_id,'user',u,'status',r->>'status');
END $$;
REVOKE ALL ON FUNCTION public.app_manual_payment(text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_manual_payment(text,text,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.app_manual_review_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE f text;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.app_is_admin() THEN
    IF split_part(new.path,'/',1)='receipts' THEN
      IF TG_OP='INSERT' AND coalesce(new.data->>'status','') NOT IN ('pending','pending_payment','pending_review') THEN RAISE EXCEPTION 'Apenas o administrador pode aprovar comprovativos'; END IF;
      IF TG_OP='UPDATE' THEN
        FOREACH f IN ARRAY ARRAY['status','userId','uid','amount','expectedAmount','paidAmount','extractedAmount','planId','currency','adminConfirmed','approvedAt','approvedBy','rejectionReason','cancellationReason','temporaryAccessExpiresAt'] LOOP
          IF old.data ? f THEN new.data:=jsonb_set(new.data,ARRAY[f],old.data->f); ELSE new.data:=new.data-f; END IF;
        END LOOP;
      END IF;
    END IF;
    IF split_part(new.path,'/',1)='users' AND array_length(string_to_array(new.path,'/'),1)=2 THEN
      FOREACH f IN ARRAY ARRAY['temporaryPlan','temporaryAccessStartedAt','temporaryAccessExpiresAt','pendingReceiptId','paymentStatus','subscriptionActivatedAt','lastCancellationReason','lastCancelledAt'] LOOP
        IF TG_OP='UPDATE' AND old.data ? f THEN new.data:=jsonb_set(new.data,ARRAY[f],old.data->f); ELSE new.data:=new.data-f; END IF;
      END LOOP;
    END IF;
  END IF;
  RETURN new;
END $$;
CREATE TRIGGER app_manual_review_guard BEFORE INSERT OR UPDATE ON public.app_docs FOR EACH ROW EXECUTE FUNCTION public.app_manual_review_guard();