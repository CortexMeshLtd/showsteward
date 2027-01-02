Feature: Setup connects my donations

  @screen @48/donations-nothing-connected
  Scenario: What setup offers, and going on without any
    Given I am not signed in to Twitch
    When I open "Donations" in setup
    Then the list has:
      | service        | says        |
      | Ko-fi          |             |
      | Tiltify        |             |
      | DonorDrive     |             |
      | Twitch charity |             |
      | StreamElements |             |
      | Streamlabs     |             |
      | Throne         |             |
      | Buy Me a Coffee |            |
      | Patreon        | Coming soon |
      | Fourthwall     | Coming soon |
    And the page doesn't say "Planned"
    And I can't press "Connect Patreon"
    And I can't press "Connect Fourthwall"
    When I press "Connect" on "DonorDrive"
    And I turn on "Twitch charity"
    Then "DonorDrive" closes
    And the page says "You aren't signed in to Twitch yet."
    And I can press "Sign in to Twitch"
    When I press "Continue"
    Then the Finish page opens
    And "Donations" says "Not chosen"

  @screen @48/set-up-kofi
  Scenario: Connecting Ko-fi in setup, with a break half way
    Given I am on "Donations" in setup
    When I press "Connect" on "Ko-fi"
    Then "Ko-fi" says "Waiting for Ko-fi"
    And I can press:
      | button                |
      | Copy                  |
      | Open Ko-fi's API page |
    When I close setup
    And I open "Donations" in setup
    And I press "Carry on" on "Ko-fi"
    Then "Ko-fi" says "Waiting for Ko-fi"
    And I can press "Copy"
    When I press "Stop setting up"
    And I answer "Disconnect"
    Then I can press "Connect Ko-fi"
    When I press "Connect" on "Ko-fi"
    And I send a test of £3.00 from Ko-fi
    Then "Ko-fi" says "Connected"
    When I press "Continue"
    Then "Donations" says "Ko-fi"

  @screen @48/set-up-tiltify @48/set-up-donordrive
  Scenario: Connecting Tiltify and DonorDrive in setup
    Given my computer's region is "the United States"
    And "Build for SpecialEffect" is at "£340.00 of £500.00"
    And "Comedy for kids" is at "US$110.00 of US$500.00"
    And I am on "Donations" in setup
    When I sign in to Tiltify
    And I choose "Build for SpecialEffect"
    And I press "Follow this campaign"
    Then "Tiltify" says "Build for SpecialEffect · £340.00 raised of £500.00"
    When I press "Connect" on "DonorDrive"
    And I type "https://www.extra-life.org/" in "Your fundraising page address"
    And I press "Connect"
    Then "DonorDrive" says "That isn't a fundraising page"
    And "Your fundraising page address" has the words "https://www.extra-life.org/"
    When I type "https://www.extra-life.org/participant/comedy" in "Your fundraising page address"
    And I press "Connect"
    Then "DonorDrive" says "Comedy for kids · US$110.00 raised of US$500.00"

  @screen @79/setup-offers-it
  Scenario: Connecting StreamElements in setup, with big letters in a small window
    Given "Text size" is set to "125%"
    And I am on "Donations" in setup
    When I press "Connect" on "StreamElements"
    Then the page says:
      | words                                                                                  |
      | Sign in to your dashboard on StreamElements' website.                                  |
      | Click your picture at the top right, then your channel's name, and choose the channel. |
      | Copy the token called JWT. The Overlay Token won't work.                               |
    When setup is as small as it goes
    Then nothing is cut off
    And "Continue" is in view
    When I type "my JWT" in "Your StreamElements JWT"
    And I press "Connect"
    Then "StreamElements" says "Connected"
    And nothing is cut off

  @screen @48/service-in-trouble
  Scenario Outline: Each service says what is wrong under its name, and still counts as set up
    Given <service> is connected
    And <trouble>
    When I open "Donations" in setup
    Then "<service>" says "<words>"
    And I can press "<button>"
    When I press "Continue"
    Then the Finish page opens
    And "Donations" says "<service>"

    Examples:
      | service | trouble                             | words                      | button        |
      | Ko-fi   | the relay can't be reached          | The relay can't be reached | Try now       |
      | Tiltify | Tiltify can't be reached            | Trying again               | Try now       |
      | Tiltify | Tiltify ended ShowSteward's sign-in | Sign in to Tiltify again   | Sign in again |

  @screen @48/set-up-twitch-charity
  Scenario: The Twitch charity switch, and its one permission
    Given Twitch has not let ShowSteward "Twitch charity"
    And I am on "Donations" in setup
    When I turn on "Twitch charity"
    Then I am asked "ShowSteward needs permission to see your charity campaign"
    When I press "Not now"
    Then "Twitch charity" is off
    When I let ShowSteward "Twitch charity" on Twitch
    Then "Twitch charity" is on
    When I turn off "Twitch charity"
    Then I am asked "Disconnect Twitch charity?"
    And I can press "Stay connected"
    When I answer "Disconnect"
    And I turn on "Twitch charity"
    Then "Twitch charity" is on
    And I am not asked anything

  @screen @48/background-service-away
  Scenario: ShowSteward's background service stops for a moment
    Given I am on "Donations" in setup
    When I press "Connect" on "DonorDrive"
    And I type "https://www.extra-life.org/participant/comedy" in "Your fundraising page address"
    And ShowSteward doesn't answer the page
    Then I can't press "Continue"
    And "Your fundraising page address" has the words "https://www.extra-life.org/participant/comedy"
    When ShowSteward answers the page again
    Then I can press "Continue"
    And "Your fundraising page address" has the words "https://www.extra-life.org/participant/comedy"
