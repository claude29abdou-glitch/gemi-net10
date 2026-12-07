using GEMI.Modules.Organisation.Contracts.Dtos;

namespace GEMI.Modules.Identite.Web.Areas.Identite.Models;

public sealed class LoginViewModel
{
    public string Username { get; set; } = "admin";
    public string? Password { get; set; }
    public string? Error { get; set; }
    public bool RequiresInitialSetup { get; set; }
    public OrganizationProfileDto? Organization { get; set; }
}
