Feature: How ShowSteward starts, on the General page

  @screen @32b/early-features-switch @shell/start-with-windows-switch @shell/run-setup-again
  Scenario: The switches of the General page, and running setup again
    Given Twitch is connected
    And OBS is connected
    And "Start with Windows" is off
    When I open the General page
    Then "Keep running in the tray when I close the window" has a lock and says "Always on"
    When I turn on "Start with Windows"
    Then I am told "ShowSteward starts when you sign in"
    When I turn off "Start with Windows"
    Then I am told "ShowSteward no longer starts by itself"
    When I turn on "Try new features early"
    And I go to another page and come back
    Then "Try new features early" is on
    And "Updates" says "Early versions"
    When I press "Run setup again"
    Then setup opens in the dashboard
    And Twitch is connected
    And OBS is connected

  @screen @shell/startup-off-in-windows
  Scenario: The General page says when Windows itself has it switched off
    Given "Start with Windows" is on
    And ShowSteward is switched off in the startup apps of Windows
    When I open the General page
    Then the page says:
      | words                                                                                                                |
      | Turned off in Windows                                                                                                |
      | ShowSteward is in Task Manager's Startup apps but switched off there, so it won't start. Switch it on there as well. |

  @screen @mac @shell/open-at-login-on-a-mac
  Scenario: On a Mac the switch has the Mac's own words
    Given ShowSteward is on a Mac
    When I open the General page
    Then the page says "Open at login"
    And the page doesn't say "Windows"

  @screen @32b/switch-descriptions
  Scenario Outline: The line under a switch never starts with "Off:"
    Given <service> is connected
    When I open the <page> page
    Then "<switch>" says "<words>"
    And no line under a switch starts with "Off:"

    Examples:
      | service | page    | switch                            | words                                                                      |
      | OBS     | OBS     | Connect when ShowSteward starts   | When off, ShowSteward leaves OBS alone until you switch this on again.     |
      | Ko-fi   | Ko-fi   | Play alerts for what Ko-fi sends  | When off, donations are still listed in Activity and counted.              |
      | Tiltify | Tiltify | Play the Donation alert           | When off, donations are still listed in Activity and counted.              |
      | OBS     | General | Open the dashboard when I go live | When your channel goes live, the dashboard opens if it isn't open already. |

  @core @32b/open-when-live
  Scenario: The dashboard opens when I go live, unless I say otherwise
    Given I have just installed ShowSteward
    And I am signed in to Twitch
    And every ShowSteward window is closed
    When my stream starts
    Then the dashboard opens
    And "Open the dashboard when I go live" is on
    When my stream ends
    And 10 minutes pass
    And my stream starts
    Then no window opens or comes forward
    And I am live
    When I turn off "Open the dashboard when I go live"
    And I close the dashboard
    And my stream ends
    And 10 minutes pass
    And my stream starts
    Then the dashboard isn't open
    And I am live

  @core @shell/not-opened-in-the-middle
  Scenario: The dashboard doesn't open in the middle of a stream
    Given "Open the dashboard when I go live" is on
    And I closed ShowSteward
    And I am live
    When ShowSteward starts with Windows
    Then the dashboard isn't open
    And I am live
    When Twitch can't be reached
    And 1 minute passes
    And Twitch answers again
    And 2 minutes pass
    Then the dashboard isn't open
    And I am live

  @by-hand @to-build @32b/start-with-windows
  Scenario: ShowSteward starts quietly with the real Windows, and opens on a real stream
    Given ShowSteward is installed
    And I turned on "Start with Windows"
    And I closed ShowSteward
    When I sign out of Windows and back in
    Then ShowSteward is in the tray
    And the dashboard isn't open
    When my stream starts
    Then the dashboard opens
