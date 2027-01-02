Feature: My DonorDrive page

  @core @42/connect-donordrive @42/donordrive-after-restart @42/disconnect-donordrive
  Scenario: My fundraising page, from the first donation to disconnecting
    Given Rookwood donated £10.00 on DonorDrive
    And "Playing for kids" is at "£110 of £500"
    And I have the goal "Goal bar", with:
      | what           | is         |
      | Which campaign | DonorDrive |
    When I follow "Playing for kids" on DonorDrive
    Then on stream, "Goal bar" says "£110 of £500"
    And no alert plays
    When Kettle_Kat donates £25.00 on DonorDrive
    Then Kettle_Kat's donation alert plays with "£25.00"
    When 15 seconds pass
    Then on stream, "Goal bar" says "£135 of £500"
    When all the alerts have played
    And ShowSteward restarts
    Then on stream, "Goal bar" says "£135 of £500"
    And no alert plays
    When I disconnect DonorDrive
    And 10 minutes pass
    Then on stream, "Goal bar" isn't showing
    And nothing is sent to DonorDrive

  @core @donations/donordrive-every-15-seconds
  Scenario: The site is never asked more than once in 15 seconds
    Given DonorDrive is connected
    When 10 minutes pass
    Then DonorDrive was asked more than once, and never twice within 15 seconds

  @core @donations/donordrive-wrong-address
  Scenario Outline: An address that isn't my page is refused, with the reason
    When I connect DonorDrive with "<address>"
    Then I am told "<words>"
    And DonorDrive isn't connected

    Examples:
      | address                                  | words                                                   |
      | a charity website's front page           | That isn't a fundraising page.                          |
      | the page of the whole event              | That's the page for the whole event.                    |
      | an address on my home network            | That isn't the address of a public website.             |
      | an address that starts with ftp://       | That address doesn't start with https://                |
      | an address with a port number            | That address has a port number or a sign-in name in it. |
      | a page that isn't there on give.site.org | give.site.org has no fundraising page at that address.  |
      | a site that isn't DonorDrive's, site.org | site.org didn't answer as a DonorDrive site.            |

  @core @donations/donordrive-teams-and-short-names
  Scenario Outline: Other addresses that work
    When I connect DonorDrive with "<address>"
    Then DonorDrive is connected
    And I follow "<page>" on DonorDrive

    Examples:
      | address                                 | page             |
      | my team's page                          | Our team         |
      | my page by its short name               | Playing for kids |
      | my page's address starting with http:// | Playing for kids |

  @screen @44/donordrive-set-up
  Scenario: A wrong address, my own page, and changing it
    Given my computer's region is "the United Kingdom"
    And "Comedy for kids" is at "CA$110.00 of CA$500.00"
    When I open the DonorDrive page
    Then "Currency of its donations" is set to "Pounds (£)"
    When I type "https://www.extra-life.org/" in "Your fundraising page address"
    And I press "Connect"
    Then the page says "That isn't a fundraising page"
    And "Your fundraising page address" has the words "https://www.extra-life.org/"
    When I choose "Canadian dollars (CA$)" for "Currency of its donations"
    And I type "https://www.extra-life.org/participant/comedy" in "Your fundraising page address"
    And I press the key "Enter"
    Then the page says:
      | words                  |
      | Connected              |
      | Comedy for kids        |
      | CA$110.00 of CA$500.00 |
    When I press "Change page"
    Then "Your fundraising page address" is empty
    When I press "Keep the page I have"
    Then the page says "Comedy for kids"

  @by-hand @donations/real-donordrive @to-build
  Scenario: A real fundraising page
    Given I have a real page, such as one for Extra Life
    When I paste its address into ShowSteward
    Then its real name, total and goal show
