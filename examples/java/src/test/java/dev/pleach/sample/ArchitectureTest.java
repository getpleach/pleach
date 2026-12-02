package dev.pleach.sample;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static com.tngtech.archunit.library.dependencies.SlicesRuleDefinition.slices;

import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchRule;

@AnalyzeClasses(
    packages = "dev.pleach.sample",
    importOptions = ImportOption.DoNotIncludeTests.class)
class ArchitectureTest {
  @ArchTest
  static final ArchRule domainDoesNotDependOnApp =
      noClasses()
          .that()
          .resideInAPackage("..domain..")
          .should()
          .dependOnClassesThat()
          // The full package: "..app.." would also match a base package with an "app" segment.
          .resideInAPackage("dev.pleach.sample.app..");

  // Acyclic dependencies: top-level packages (app, domain, and any added later) never form a cycle.
  @ArchTest
  static final ArchRule noPackageCycles =
      slices().matching("dev.pleach.sample.(*)..").should().beFreeOfCycles();
}
