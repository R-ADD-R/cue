from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("m0_platform_web", "0031_personalstudyprofile_portrait_cache")]

    operations = [
        migrations.AddField(
            model_name="materialoutline",
            name="generation",
            field=models.JSONField(blank=True, default=dict),
        ),
    ]
