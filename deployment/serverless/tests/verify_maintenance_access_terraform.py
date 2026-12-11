"""Verify maintenance associations cannot plan the host, using synthetic inputs.

No deployment state/configuration, AWS calls, or resource applies are used.
Run through uv with the repository's Terraform provider already installed.
"""
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from common.terraform import Terraform, require_temporary_access_create


def main() -> None:
    installed = ROOT / "infrastructure/tf"
    source = (installed / "database.tf").read_text()
    blocks = []
    for declaration in (
        'variable "maintenance_database_network_interface_id"',
        'resource "aws_eip" "temporary_postgres"',
        'resource "aws_eip_association" "temporary_postgres"',
        'resource "aws_eip_association" "maintenance_postgres"',
    ):
        match = re.search(r"^" + re.escape(declaration) + r" \{.*?^\}", source, re.M | re.S)
        if match is None:
            raise RuntimeError(f"missing fixture source: {declaration}")
        blocks.append(match[0])
    stub = '''
terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.23" }
  }
}
provider "aws" {
  region = "ca-central-1"
  access_key = "synthetic-access-key"
  secret_key = "synthetic-secret-key"
  skip_credentials_validation = true
  skip_requesting_account_id = true
  skip_metadata_api_check = true
}
variable "enable_temporary_public_access" { default = true }
locals {
  resource_prefix = "maintenance-test"
  common_tags = {}
}
resource "aws_launch_template" "postgres" { name = "must-not-be-planned" }
resource "aws_instance" "postgres" {
  ami = "ami-00000000000000000"
  instance_type = "t4g.micro"
  launch_template { id = aws_launch_template.postgres.id }
}
'''
    with tempfile.TemporaryDirectory(prefix="expense-maintenance-plan-") as directory:
        work = Path(directory)
        (work / "main.tf").write_text(stub + "\n".join(blocks))
        shutil.copy(installed / ".terraform.lock.hcl", work / ".terraform.lock.hcl")
        subprocess.run([
            "terraform", f"-chdir={work}", "init", "-backend=false", "-input=false",
            f"-plugin-dir={installed / '.terraform/providers'}",
        ], check=True, capture_output=True)
        variables = work / "variables.json"
        variables.write_text(json.dumps({"maintenance_database_network_interface_id": "eni-00000000000000000"}))
        client = Terraform(work, variables)
        plan = work / "maintenance.tfplan"
        client.plan(plan, targets=("aws_eip.temporary_postgres", "aws_eip_association.maintenance_postgres"))
        actions = require_temporary_access_create(client.show_plan(plan))
        expected = {"aws_eip.temporary_postgres[0]": ["create"], "aws_eip_association.maintenance_postgres[0]": ["create"]}
        if actions != expected:
            raise RuntimeError(f"maintenance graph includes unexpected resources: {actions}")
        print("maintenance_plan=passed host_and_launch_template_excluded=true")


if __name__ == "__main__":
    main()
