[CmdletBinding()]
param(
  [string]$BaseUrl = 'http://127.0.0.1:5000',
  [string]$PassengerIdentifier = 'student001@example.test',
  [string]$ConductorIdentifier = 'DEMO-CON-001'
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$baseUri = [Uri]$BaseUrl
if ($baseUri.Scheme -ne 'http' -or $baseUri.Host -notin @('127.0.0.1', 'localhost', '::1')) {
  throw 'This demo flow runner only sends credentials to a local HTTP server (127.0.0.1, localhost, or ::1).'
}
$BaseUrl = $baseUri.GetLeftPart([UriPartial]::Authority).TrimEnd('/')

function Invoke-LocalApi {
  param(
    [Parameter(Mandatory)][ValidateSet('GET', 'POST', 'PATCH')][string]$Method,
    [Parameter(Mandatory)][string]$Path,
    [Parameter(Mandatory)][Microsoft.PowerShell.Commands.WebRequestSession]$Session,
    [AllowNull()][object]$Body
  )

  $request = @{
    Method = $Method
    Uri = "$BaseUrl$Path"
    WebSession = $Session
    TimeoutSec = 8
    ErrorAction = 'Stop'
  }
  if ($null -ne $Body) {
    $request.ContentType = 'application/json'
    $request.Body = ConvertTo-Json -InputObject $Body -Depth 8 -Compress
  }

  try {
    return Invoke-RestMethod @request
  } catch {
    $response = $_.Exception.Response
    if ($null -ne $response) {
      $reader = $null
      try {
        $reader = [System.IO.StreamReader]::new($response.GetResponseStream())
        $responseText = $reader.ReadToEnd()
        if ($responseText) {
          throw "$Method $Path failed with HTTP $([int]$response.StatusCode): $responseText"
        }
      } finally {
        if ($null -ne $reader) { $reader.Dispose() }
      }
    }
    throw "$Method $Path failed: $($_.Exception.Message)"
  }
}

Write-Host 'This run will request and consume a local demo OTP, create one passenger ticket, mark it used during conductor verification, and record the scans. No payment is collected.'
$confirmation = Read-Host 'Type RUN to continue'
if ($confirmation -cne 'RUN') {
  Write-Host 'Cancelled. No API actions were sent.'
  exit 1
}

$healthSession = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
$health = Invoke-LocalApi -Method GET -Path '/api/health' -Session $healthSession -Body $null
if ($health.status -ne 'ok' -or $health.database -ne 'connected') {
  throw "Backend health is not ready: status=$($health.status), database=$($health.database)."
}
Write-Host 'Backend and MySQL health: ready.'

$passengerSession = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
$otpResponse = Invoke-LocalApi -Method POST -Path '/api/auth/otp/request' -Session $passengerSession -Body @{
  identifier = $PassengerIdentifier
}
$otpCodeProperty = $otpResponse.PSObject.Properties['demoCode']
if ($null -eq $otpCodeProperty -or -not $otpCodeProperty.Value) {
  throw 'No local demo OTP was returned. Confirm the passenger account exists and NODE_ENV is not production.'
}
$null = Invoke-LocalApi -Method POST -Path '/api/auth/otp/verify' -Session $passengerSession -Body @{
  identifier = $PassengerIdentifier
  otp = [string]$otpCodeProperty.Value
}
$otpResponse = $null
$otpCodeProperty = $null
Write-Host 'Passenger OTP sign-in: successful.'

$conductorPasswordSecure = Read-Host "Enter the password for conductor '$ConductorIdentifier' (input is hidden)" -AsSecureString
$passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($conductorPasswordSecure)
try {
  $conductorPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
}

$conductorSession = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
$null = Invoke-LocalApi -Method POST -Path '/api/conductor/auth/login' -Session $conductorSession -Body @{
  identifier = $ConductorIdentifier
  password = $conductorPassword
}
$conductorPassword = $null
$dashboard = Invoke-LocalApi -Method GET -Path '/api/conductor/dashboard' -Session $conductorSession -Body $null
if (-not $dashboard.trip -or -not $dashboard.trip.busRegistrationNumber) {
  throw 'This conductor has no active assigned trip. Assign/start a trip in the admin dashboard first.'
}
Write-Host "Conductor sign-in: successful. Active trip route $($dashboard.trip.routeCode) $($dashboard.trip.direction)."

$busesResponse = Invoke-LocalApi -Method GET -Path '/api/transit/buses' -Session $passengerSession -Body $null
$registrationNumber = [string]$dashboard.trip.busRegistrationNumber
$bus = $busesResponse.buses | Where-Object {
  $_.registrationNumber -eq $registrationNumber -and $_.status -eq 'running'
} | Select-Object -First 1
if (-not $bus) {
  throw "The conductor's assigned bus '$registrationNumber' is not listed as running."
}
if ($bus.staticQrValue -notmatch '^bmtc://bus/(.+)$') {
  throw 'The selected bus has an unexpected static QR value.'
}
$scannedRegistration = [Uri]::UnescapeDataString($Matches[1])
$encodedRegistration = [Uri]::EscapeDataString($scannedRegistration)

$boarding = Invoke-LocalApi -Method GET -Path "/api/transit/buses/$encodedRegistration/boarding" -Session $passengerSession -Body $null
if (-not $boarding.bookingToken -or -not $boarding.trip.destinations) {
  throw 'Bus QR lookup did not return a booking token and downstream destinations.'
}
$destination = $boarding.trip.destinations | Select-Object -First 1
if (-not $destination) {
  throw 'There is no downstream stop available. Ask the conductor to update the current stop or select a trip with a later stop.'
}
Write-Host "Static bus QR lookup: successful. Boarding at $($boarding.trip.boardingStop); destination $($destination.name)."

$bookingBody = @{
  destinationStopSequence = [int]$destination.sequence
  passengerCounts = @(@{ category = 'general'; count = 1 })
  bookingToken = [string]$boarding.bookingToken
}
$quoteResponse = Invoke-LocalApi -Method POST -Path "/api/transit/buses/$encodedRegistration/fare-quote" -Session $passengerSession -Body $bookingBody
$quote = $quoteResponse.quote
if ($null -eq $quote -or $null -eq $quote.fare) {
  throw 'Fare quote response did not include a fare.'
}
Write-Host "Fare quote: $($quote.fare.currency) $($quote.fare.total)."

$ticketBody = @{
  registrationNumber = $scannedRegistration
  destinationStopSequence = [int]$destination.sequence
  passengerCounts = @(@{ category = 'general'; count = 1 })
  bookingToken = [string]$boarding.bookingToken
}
$ticketResponse = Invoke-LocalApi -Method POST -Path '/api/tickets' -Session $passengerSession -Body $ticketBody
$publicId = [string]$ticketResponse.ticket.publicId
if (-not $publicId) {
  throw 'Ticket creation response did not include a public ticket identifier.'
}
Write-Host "Ticket creation: successful. Ticket reference $($ticketResponse.ticket.reference); fare $($ticketResponse.ticket.fare.total)."

$verification = Invoke-LocalApi -Method POST -Path '/api/conductor/tickets/verify' -Session $conductorSession -Body @{
  publicId = $publicId
}
if (-not $verification.verification.accepted) {
  throw "Conductor verification was not accepted: $($verification.verification.result) - $($verification.verification.message)"
}
Write-Host 'Conductor scan: accepted and ticket marked used.'

$duplicate = Invoke-LocalApi -Method POST -Path '/api/conductor/tickets/verify' -Session $conductorSession -Body @{
  publicId = $publicId
}
if ($duplicate.verification.result -ne 'already_used') {
  throw "Duplicate scan guard returned unexpected result '$($duplicate.verification.result)'."
}
Write-Host 'Duplicate scan check: rejected as already used.'
Write-Host 'End-to-end demo flow completed.'
