param([Parameter(Mandatory)][string]$File)
$ErrorActionPreference='Stop'
$zip=Join-Path ([IO.Path]::GetTempPath()) 'xd3.zip'
if(!(Test-Path $zip)){Invoke-WebRequest 'https://www.xrepository.de/api/xrepository/urn:xoev-de:xdomea:kosit:standard:xdomea_3.0.0:xmlschema' -OutFile $zip}
if((Get-FileHash $zip).Hash -ne 'CE1E6618D3AE883CBEDE9F8560C4F3B25A3DB0F3926FFB6A761DF26BF3C0B5FC'){throw 'Unexpected schema archive'}
$dir=Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid())
$tempRoot=$dir
Expand-Archive $zip $dir
try {
$dir=Join-Path $dir 'xdomea_3-0-0_XML-Schemata'
$xs=[System.Xml.Schema.XmlSchemaSet]::new();$xs.XmlResolver=[System.Xml.XmlUrlResolver]::new();$s=$xs.Add("urn:xoev-de:xdomea:schema:3.0.0","$dir/xdomea-Nachrichten-AbgabeDurchfuehren.xsd");$xs.Compile();$root=$s.Elements.Values | Where-Object Name -eq 'Abgabe.Abgabe.0401'; function showSchema($e,$d=0){if($d -gt 16 -or $null -eq $e){return};if($e.Name){(' '*$d)+$e.Name+' '+$e.ElementSchemaType.Name+' '+($e.ElementSchemaType.AttributeUses.Values.Name -join ',');showSchema $e.ElementSchemaType.ContentTypeParticle ($d+1)}else{foreach($i in $e.Items){if($i.MinOccurs){showSchema $i $d;if($e -is [System.Xml.Schema.XmlSchemaChoice]){break}}}}};
$cfg=[System.Xml.XmlReaderSettings]::new()
$cfg.Schemas=$xs
$cfg.ValidationType='Schema'
$reader=[System.Xml.XmlReader]::Create((Resolve-Path $File).Path,$cfg)
try {
[void]$reader.MoveToContent()
if($reader.LocalName -ne 'Abgabe.Abgabe.0401' -or $reader.NamespaceURI -ne $s.TargetNamespace){throw 'Incorrect root'}
while($reader.Read()){}
'XDOMEA 3.0.0 XSD passed'
}finally{$reader.Dispose()}
}finally{if((Split-Path $tempRoot -Parent) -eq ([IO.Path]::GetTempPath().TrimEnd('\','/'))){Remove-Item -LiteralPath $tempRoot -Recurse}}
