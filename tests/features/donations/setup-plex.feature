Feature: Setup connects Plex

  @screen @48/connect-plex
  Scenario: Connecting Plex, from its code to my music library
    Given my Plex server "Attic" has the libraries:
      | library | songs | albums |
      | Music   | 24    | 20     |
    And my Plex server "Shed NAS" is offline
    And the next code from Plex is "K7XQ"
    And I am on "Connect Plex" in setup
    When I press "Connect Plex"
    Then "plex.tv" opens in my browser
    And the page says "K7XQ"
    And I can't press "Continue"
    When I press "Open Plex again"
    Then "plex.tv" opens in my browser
    And the page says "K7XQ"
    When I approve ShowSteward on Plex
    Then the page says "Signed in to Plex"
    And these say:
      | what     | says      |
      | Attic    | Reachable |
      | Shed NAS | Offline   |
    When I choose "Attic"
    Then "Music" is on
    And "Music" says "24 tracks · 20 albums"

  @screen @donations/plex-did-not-connect
  Scenario: Plex can't be reached, and then its code runs out, and I try again each time
    Given Plex can't be reached
    And I am on "Connect Plex" in setup
    When I press "Connect Plex"
    Then the page says "Plex did not connect"
    And I can press "Skip this step"
    When Plex answers again
    And the next code from Plex is "K7XQ"
    And I press "Try again"
    Then the page says "K7XQ"
    When the code from Plex runs out
    Then the page says "Plex did not connect"
    When the next code from Plex is "B2MN"
    And I press "Try again"
    Then the page says "B2MN"
    And the page doesn't say "K7XQ"

  @screen @donations/plex-details-without-code
  Scenario: The details I can show somebody who helps me have no code in them
    Given the next code from Plex is "B2MN"
    And I am on "Connect Plex" in setup
    When I press "Connect Plex"
    Then the page says "B2MN"
    When I press "Something not working?"
    And I press "Show details"
    Then the page says "Plex sign-in · not approved yet"
    And the page doesn't say "B2MN"

  @core @donations/plex-only-ticked-libraries @donations/plex-nothing-before-continue
  Scenario: Only the libraries I ticked are added, and nothing until I continue
    Given my Plex server "Attic" has the libraries:
      | library     | songs     |
      | Music       | Tidewater |
      | Soundtracks | Amber     |
    When I choose the Plex server "Attic" in setup
    Then "Tidewater" isn't in my library
    When I finish "Connect Plex" in setup with only these ticked:
      | choice |
      | Music  |
    Then "Tidewater" is in my library
    And "Amber" isn't in my library

  @screen @donations/plex-other-server-asks
  Scenario: Coming back to Plex in setup, and choosing another server
    Given only "Music" of my Plex server "Attic" is in use
    And my Plex server "Shed NAS" is offline
    When I open "Connect Plex" in setup
    Then the page says "Your Plex libraries are part of your music now."
    And only these are ticked:
      | choice |
      | Music  |
    When I choose "Shed NAS"
    Then the page says "Use Shed NAS instead of Attic?"
    And I can press "Keep it as it is"
    When I press "Use Shed NAS"
    Then the page says "Shed NAS could not be used"
    And "Attic" is chosen
    When my Plex server "Shed NAS" comes back
    And I choose "Shed NAS"
    And I press "Use Shed NAS"
    Then "Shed NAS" is chosen
