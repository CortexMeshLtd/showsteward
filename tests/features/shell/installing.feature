Feature: Installing ShowSteward

  @by-hand @to-build @0/installer-opens-app @0/start-menu-and-version @0/converter-and-voice-included
  Scenario: Installing it on a PC that hasn't had it
    Given ShowSteward is not on this PC
    When I open the installer
    Then ShowSteward installs and opens, and Windows never asks for an administrator or says "Windows protected your PC", as the installer is signed
    When I look in the Start menu
    Then "ShowSteward" is there, with the chair as its icon
    And General in the Studio says the same version as the installer's name
    When I open Diagnostics and then Read aloud in the Studio
    Then nothing says the file converter is missing
    And the voice Stuart Bell is there, and speaks when I press "Test"

  @by-hand @to-build @0/install-over-the-top @0/uninstall-keeps-settings
  Scenario: Installing over the top, and uninstalling
    Given I use ShowSteward and am signed in to Twitch
    When I run the same installer again
    Then ShowSteward opens with my sign-in, alerts, animations and layout as they were, and there is one tray icon
    When I uninstall ShowSteward in Windows Settings
    Then the app and its tray icon go
    When I install it again
    Then my settings and animations are still there

  @by-hand @to-build @shell/unsigned-copy-still-installs
  Scenario: A test copy that isn't signed
    Given I have an installer that isn't signed
    When I open it and Windows says "Windows protected your PC"
    Then "More info" and then "Run anyway" installs it
