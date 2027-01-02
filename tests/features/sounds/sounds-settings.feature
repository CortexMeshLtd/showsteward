Feature: Settings for all my sounds

  @screen @82/settings-and-list-page @sounds/most-waiting-refused @sounds/alerts-page-opens-settings
  Scenario: I open the settings from the Alerts page, and what I change is kept
    Given I am on the Alerts page
    When I press "Open Sounds"
    Then "Settings" is chosen
    When I set "Wait for a new sound" to "45"
    And I turn off "Only while I'm live"
    And I set "Most sounds waiting at once" to "5"
    And I turn off "Lower the music while a sound plays"
    And I turn off "Show it for a new sound"
    And I set "#sounds answers" to "Play one: {link}"
    And I go to another page and come back
    Then my settings are:
      | setting                             | is               |
      | Wait for a new sound                | 45 seconds       |
      | Only while I'm live                 | off              |
      | Most sounds waiting at once         | 5 sounds         |
      | Lower the music while a sound plays | off              |
      | Show it for a new sound             | off              |
      | #sounds answers                     | Play one: {link} |
    When I set "Most sounds waiting at once" to "0"
    Then the page says "a whole number from 1 to 20"
    When I set "Most sounds waiting at once" to "21"
    Then the page says "a whole number from 1 to 20"
    When I press "Commands" on "the menu"
    Then I am asked "If you leave now, they are lost."

  @screen @sounds/volume-opens-the-mixer
  Scenario: The volume of all my sounds is one press away
    Given I am on the Sounds page
    When I press "Settings"
    And I press "Open the mixer"
    Then the Mixer page opens

  @screen @sounds/list-page-off-at-first
  Scenario: The page listing my sounds is off until I turn it on
    Given I have just installed ShowSteward
    When I open "Sounds' Settings"
    Then "A page listing your sounds" is off

  @core @sounds/test-menu-no-sounds
  Scenario: The Test menu says so when I have no sounds
    Given I have no sounds
    When I choose "A sound" in the menu of "Test"
    Then I am told "You have no sounds yet. Add one in Sounds."

  @core @82/kept-in-set-up-file
  Scenario: What I save has my sounds, and never who played them
    Given I have the sound "#airhorn", with:
      | what      | is         |
      | Wait      | 45 seconds |
      | Played by | Kettle_Kat |
    And "A page listing your sounds" is on
    When I save a "support bundle"
    Then the file "support bundle" has none of these:
      | words                      |
      | Kettle_Kat                 |
      | A page listing your sounds |
    When I save a "set-up file"
    Then the file "set-up file" has none of these:
      | words                      |
      | Kettle_Kat                 |
      | A page listing your sounds |
    When I put my set-up file into a new copy of ShowSteward
    Then the sound "#airhorn" has:
      | what   | is         |
      | Wait   | 45 seconds |
      | Played | 0 times    |

  @screen @82/small-light-and-tab
  Scenario Outline: Nothing about sounds is cut off in a small window in the <look> look
    Given I have the sound "#bonk"
    And the Studio is 900 by 640
    And my settings are:
      | setting   | is     |
      | Theme     | <look> |
      | Text size | 125%   |
    When I open the Sounds page
    Then nothing is cut off
    And the keyboard reaches everything on the page
    When I open the sound "#bonk"
    Then nothing is cut off
    And the keyboard reaches everything on the page
    When I open "Sounds' Settings"
    Then nothing is cut off
    And the keyboard reaches everything on the page

    Examples:
      | look  |
      | Dark  |
      | Light |
