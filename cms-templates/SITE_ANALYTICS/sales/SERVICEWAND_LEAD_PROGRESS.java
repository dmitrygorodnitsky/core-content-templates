package com.pixelnation.cms.generated;

import java.util.*;
import java.time.Instant;
import jakarta.persistence.LockModeType;
import org.springframework.beans.factory.annotation.Autowired;
import com.pixelnation.cms.domain.Form;
import com.pixelnation.cms.persistence.iface.IFormManager;
import com.pixelnation.common.exception.ApplicationException;
import com.pixelnation.common.util.Auth;
import com.pixelnation.common.util.TransactionUtils;

public class MAIN_CLASS {
    @Autowired private IFormManager formManager;
    @Autowired private TransactionUtils transactionUtils;
    private static final String KEY = "MARKETING_LEAD";
    private static final Set<String> TYPES = Set.of("SNOW_REMOVAL_REQUEST_DEMO", "FIELD_SERVICE_EARLY_ACCESS",
            "REQUEST_DEMO_FORM_TYPE", "GENERAL_PARTNERS_FORM");
    private static final Set<String> REASONS = Set.of("NO_FIT", "TIMING", "COST", "NO_RESPONSE", "OTHER");

    public Map<String,Object> record(Integer formId, String action, String reason) {
        if (formId == null || formId <= 0 || Auth.getAuthenticatedOrganization() == null
                || !"SERVICEWAND".equals(Auth.getAuthenticatedOrganization().getCode())
                || Auth.getAuthenticatedUser() == null) throw new ApplicationException("Select ServiceWand and a lead");
        if (!(("QUALIFIED".equals(action) && "NONE".equals(reason))
                || ("LOST".equals(action) && reason != null && REASONS.contains(reason)))) {
            throw new ApplicationException("Invalid lead decision");
        }
        if (transactionUtils == null || formManager == null) {
            com.pixelnation.common.aspects.ApplicationContextProvider.getApplicationContext()
                    .getAutowireCapableBeanFactory().autowireBean(this);
        }
        return transactionUtils.getInNewTxRW(() -> {
            if (!Auth.isAuthenticatedSystemAdmin() && (!Auth.hasPermission("P_FORM_R") || !Auth.hasPermission("P_FORM_W"))) {
                throw new ApplicationException("Form read and write permissions required");
            }
            Form lead = formManager.get(formId.longValue(), LockModeType.PESSIMISTIC_WRITE);
            if (lead == null || lead.getOrganization() == null || !lead.getOrganization().getId().equals(Auth.getAuthenticatedOrganization().getId())
                    || lead.getType() == null || !TYPES.contains(lead.getType().getCode())) {
                throw new ApplicationException("Select a ServiceWand sales lead");
            }
            Map<String,Object> metadata = lead.getMetadata() == null ? new LinkedHashMap<>() : new LinkedHashMap<>(lead.getMetadata());
            Map<String,Object> history = new LinkedHashMap<>();
            if (metadata.containsKey(KEY)) {
                if (!(metadata.get(KEY) instanceof Map<?,?> old)) throw new ApplicationException("Invalid decision history");
                old.forEach((key,value) -> history.put(String.valueOf(key), value));
            }
            String prefix = "QUALIFIED".equals(action) ? "qualified" : "lost";
            if ("LOST".equals(history.get("stage")) && (!"LOST".equals(action) || !reason.equals(history.get("reason"))))
                throw new ApplicationException("This lead was already closed");
            if (!history.containsKey(prefix + "At")) {
                history.put("stage", action);
                history.put(prefix + "At", Instant.now().toEpochMilli());
                history.put(prefix + "By", Auth.getAuthenticatedUser().getId());
                if ("LOST".equals(action)) history.put("reason",reason);
                metadata.put(KEY,history);
                lead.setMetadata(metadata);
                formManager.save(lead);
            }
            return Map.of("formId", formId, "stage", action, "observed", history.get(prefix + "At"));
        });
    }
}
