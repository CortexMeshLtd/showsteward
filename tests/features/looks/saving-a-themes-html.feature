Feature: HTML in a theme waits until I save it

  @screen @9e/leaving-asks-to-save
  Scenario: Leave with HTML that isn't saved
    Given the HTML of "Goal bar" is open in the theme "Creeper Cosy"
    When I type "<b>{name}</b>" in "HTML"
    And I go to another page
    Then I am asked "Save your changes to Creeper Cosy?"
    And the page says "You changed the HTML of Goal bar."
    When I answer "Keep editing"
    Then "HTML" has the words "<b>{name}</b>"
    When I open the Commands page
    And I answer "Don't save"
    Then the Commands page opens
    And the theme "Creeper Cosy" is as I left it

  @journey @looks/asked-from-dashboard
  Scenario: The dashboard and the Studio's X ask too, and Open Studio leaves me to it
    Given the HTML of "Goal bar" is open in the theme "Creeper Cosy"
    And I typed "<b>{name}</b>" in "HTML"
    When I open the dashboard
    And I press "Open Studio"
    Then the Studio opens
    And "HTML" has the words "<b>{name}</b>"
    And I am not asked anything
    When I open the dashboard
    And I press "Music"
    And I press "Add music"
    Then I am asked "Save your changes to Creeper Cosy?"
    When I answer "Keep editing"
    And I close the Studio
    Then I am asked "Save your changes to Creeper Cosy?"

  @core @9e/look-file-and-theme
  Scenario: Viewers see nothing of my HTML until I save it
    Given the theme "Marquee" is on stream
    And I have the file "bar.showsteward-look", with:
      | what              | is            |
      | HTML for Goal bar | <b>{name}</b> |
    When I make the theme "My Marquee", with:
      | what                                | is      |
      | Copy of                             | Marquee |
      | Put it on my stream with the change | on      |
    Then on stream, "Goal bar" looks as it did
    When I start the HTML of "Goal bar" in "My Marquee" from "bar.showsteward-look"
    Then my unsaved HTML for "Goal bar" in "My Marquee" is "<b>{name}</b>"
    And on stream, "Goal bar" looks as it did
    When I save the theme "My Marquee"
    Then on stream, the theme draws:
      | part     | what | is                |
      | Goal bar | HTML | mine for Goal bar |

  @screen @9e/changed-in-another-window
  Scenario: The same theme open in two windows
    Given I have the theme "Creeper Cosy" open
    When I choose "Chat"
    And the theme "Creeper Cosy" is changed in another window to have:
      | what          | is   |
      | Chat's border | 6 px |
    Then "Border" is set to "6 px"
    When I press "Edit the HTML"
    And I type '<p each="message">{name}</p>' in "HTML"
    And the theme "Creeper Cosy" is changed in another window to have:
      | what          | is   |
      | Chat's border | 8 px |
    And I press "Save"
    Then I am told "Saved"
    And the theme "Creeper Cosy" has:
      | what          | is                           |
      | Chat's border | 8 px                         |
      | HTML for Chat | <p each="message">{name}</p> |

  @screen @looks/theme-deleted-in-another-window
  Scenario: The theme I am changing is deleted in another window
    Given the HTML of "Chat" is open in the theme "Creeper Cosy"
    When I type "<b>{name}</b>" in "HTML"
    And the theme "Creeper Cosy" is deleted in another window
    Then the page says "That theme isn't there any more"
