using GEMI.Modules.Maintenance.Core.Features.Cases;
using GEMI.SharedUI.Formatting;

namespace GEMI.Modules.Maintenance.Web.Components;

/// <summary>Champ d'une fenêtre d'étape : clé snake_case de l'ancienne API, libellé, type (text, textarea, date, number, checkbox).</summary>
public sealed record StepField(string Name, string Label, string Type);

/// <summary>Accès aux champs de <see cref="CaseForm"/> par leur nom d'origine (deposit_number, pickup_at...).</summary>
public static class CaseFormFields
{
    public static string Get(CaseForm f, string name) => name switch
    {
        "deposit_number" => f.DepositNumber,
        "deposited_at" => f.DepositedAt,
        "depositor_name" => f.DepositorName,
        "holder_position" => f.HolderPosition,
        "maintenance_unit_id" => f.MaintenanceUnitId,
        "fault_description" => f.FaultDescription,
        "accessories" => f.Accessories,
        "designation" => f.Designation,
        "serial_number" => f.SerialNumber,
        "internal_diagnosis" => f.InternalDiagnosis,
        "internal_work" => f.InternalWork,
        "internal_technician" => f.InternalTechnician,
        "external_reason" => f.ExternalReason,
        "external_service" => f.ExternalService,
        "external_sent_at" => f.ExternalSentAt,
        "external_return_at" => f.ExternalReturnAt,
        "external_work" => f.ExternalWork,
        "external_cost" => f.ExternalCost,
        "irreparable_report" => f.IrreparableReport,
        "pickup_number" => f.PickupNumber,
        "pickup_at" => f.PickupAt,
        "intervention_summary" => f.InterventionSummary,
        "c7_number" => f.C7Number,
        _ => "",
    };

    public static void Set(CaseForm f, string name, string value)
    {
        switch (name)
        {
            case "deposit_number": f.DepositNumber = value; break;
            case "deposited_at": f.DepositedAt = value; break;
            case "depositor_name": f.DepositorName = value; break;
            case "holder_position": f.HolderPosition = value; break;
            case "maintenance_unit_id": f.MaintenanceUnitId = value; break;
            case "fault_description": f.FaultDescription = value; break;
            case "accessories": f.Accessories = value; break;
            case "designation": f.Designation = value; break;
            case "serial_number": f.SerialNumber = value; break;
            case "internal_diagnosis": f.InternalDiagnosis = value; break;
            case "internal_work": f.InternalWork = value; break;
            case "internal_technician": f.InternalTechnician = value; break;
            case "external_reason": f.ExternalReason = value; break;
            case "external_service": f.ExternalService = value; break;
            case "external_sent_at": f.ExternalSentAt = value; break;
            case "external_return_at": f.ExternalReturnAt = value; break;
            case "external_work": f.ExternalWork = value; break;
            case "external_cost": f.ExternalCost = value; break;
            case "irreparable_report": f.IrreparableReport = value; break;
            case "pickup_number": f.PickupNumber = value; break;
            case "pickup_at": f.PickupAt = value; break;
            case "intervention_summary": f.InterventionSummary = value; break;
            case "c7_number": f.C7Number = value; break;
        }
    }

    /// <summary>Valeurs du dossier pour la fenêtre de correction (caseRow[key] ?? '').</summary>
    public static CaseForm FromCase(MaintenanceCaseRow c) => new()
    {
        DepositNumber = c.DepositNumber ?? "",
        DepositedAt = c.DepositedAt ?? "",
        DepositorName = c.DepositorName ?? "",
        HolderPosition = c.HolderPosition ?? "",
        MaintenanceUnitId = c.MaintenanceUnitId ?? "",
        FaultDescription = c.FaultDescription ?? "",
        Accessories = c.Accessories ?? "",
        InternalDiagnosis = c.InternalDiagnosis ?? "",
        InternalWork = c.InternalWork ?? "",
        InternalTechnician = c.InternalTechnician ?? "",
        ExternalReason = c.ExternalReason ?? "",
        ExternalService = c.ExternalService ?? "",
        ExternalSentAt = c.ExternalSentAt ?? "",
        ExternalReturnAt = c.ExternalReturnAt ?? "",
        ExternalWork = c.ExternalWork ?? "",
        ExternalCost = c.ExternalCost is { } cost ? PeopleAndUnits.Number(cost) : "",
        IrreparableReport = c.IrreparableReport ?? "",
        PickupNumber = c.PickupNumber ?? "",
        PickupAt = c.PickupAt ?? "",
        InterventionSummary = c.InterventionSummary ?? "",
        Designation = c.Designation ?? "",
        SerialNumber = c.SerialNumber ?? "",
        C7Number = c.C7Number ?? "",
    };

    public static string StatusLabel(string? status, bool isAr) => status switch
    {
        "Internal" => isAr ? "معطل: صيانة داخلية" : "En panne : maintenance interne",
        "External" => isAr ? "معطل: تصليح خارجي" : "En panne : réparation externe",
        "Repaired" => isAr ? "في الخدمة" : "En fonction",
        "Irreparable" => isAr ? "غير قابل للإصلاح" : "Irréparable",
        _ => status ?? "",
    };

    public static string StatusStyle(string? status) => status switch
    {
        "Internal" => "border-amber-300 bg-amber-50 text-amber-800",
        "External" => "border-orange-300 bg-orange-50 text-orange-800",
        "Repaired" => "border-emerald-300 bg-emerald-50 text-emerald-800",
        "Irreparable" => "border-rose-300 bg-rose-50 text-rose-800",
        _ => "",
    };
}
